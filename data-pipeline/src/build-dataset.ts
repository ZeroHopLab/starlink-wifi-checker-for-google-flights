import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StarlinkDatasetSchema } from '../../shared/schema.js';
import { fetchUnitedFleetRadar } from './sources/united-fleetradar.js';
import { fetchAlaskaTracker } from './sources/alaska-tracker.js';
import { fetchDoesMyFlightStarlinkAll } from './sources/doesmyflight-tracker.js';
import { mergeAndValidateDataset, type LiveAirlinePatch } from './merge-and-validate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

async function main(): Promise<void> {
  const skipLive = process.argv.includes('--offline');
  const curatedPath = path.join(repoRoot, 'data-pipeline/curated-airlines.json');
  const bundledOutputPath = path.join(repoRoot, 'shared/data/starlink-fleet.json');
  const cdnOutputPath = path.join(repoRoot, 'data-pipeline/out/starlink-fleet.json');

  const curatedRaw = JSON.parse(await readFile(curatedPath, 'utf8')) as unknown;
  const curatedBaseline = StarlinkDatasetSchema.parse(curatedRaw);
  const trackedIatas = new Set(Object.keys(curatedBaseline.airlines));

  let previousRaw: unknown = undefined;
  try {
    previousRaw = JSON.parse(await readFile(bundledOutputPath, 'utf8')) as unknown;
  } catch {
    // First build — no previous snapshot
  }

  const patches: LiveAirlinePatch[] = [];
  const authoritativeIatas = new Set<string>();

  if (!skipLive) {
    // 1. Official United FleetRadar (when reachable)
    console.log('[data-pipeline] Fetching United FleetRadar official tracker...');
    const uaLive = await fetchUnitedFleetRadar();
    if (uaLive) {
      console.log(
        `[data-pipeline] United FleetRadar fetched: ${uaLive.fleetTotals.equipped}/${uaLive.fleetTotals.total} across ${uaLive.fleet.length} fleet families (as of ${uaLive.dataAsOf}).`,
      );
      patches.push({
        iata: 'UA',
        dataAsOf: uaLive.dataAsOf,
        mode: 'authoritative',
        fleet: uaLive.fleet,
        fleetTotals: uaLive.fleetTotals,
        sourceUrl: 'https://fleetradar.united.com/program/starlink',
      });
      authoritativeIatas.add('UA');
    } else {
      console.warn(
        '[data-pipeline] United FleetRadar unreachable; will use multi-airline fallback for UA.',
      );
    }

    // 2. Official Alaska & Hawaiian Airlines Starlink Tracker
    console.log('[data-pipeline] Fetching Alaska & Hawaiian official tracker...');
    const alaskaPatches = await fetchAlaskaTracker();
    if (alaskaPatches.length > 0) {
      for (const p of alaskaPatches) {
        console.log(
          `[data-pipeline] Alaska official tracker fetched ${p.iata}: ${p.fleetTotals.equipped}/${p.fleetTotals.total} across ${p.fleet.length} types (as of ${p.dataAsOf}).`,
        );
        patches.push(p);
        authoritativeIatas.add(p.iata);
      }
    } else {
      console.warn('[data-pipeline] Alaska official tracker unavailable; keeping baseline for AS/HA.');
    }

    // 3. Multi-airline structured tracker (DoesMyFlightHaveStarlink — monotonic forward progress across all 50+ tracked airlines)
    console.log('[data-pipeline] Fetching multi-airline Starlink tracker (DoesMyFlightHaveStarlink)...');
    const dmfPatches = await fetchDoesMyFlightStarlinkAll(authoritativeIatas, trackedIatas);
    console.log(
      `[data-pipeline] Multi-airline tracker fetched ${dmfPatches.length} active airline snapshots: ${dmfPatches.map((p) => `${p.iata}(${p.fleetTotals.equipped})`).join(', ') || 'none'}.`,
    );
    patches.push(...dmfPatches);
  } else {
    console.log('[data-pipeline] Running in --offline mode using curated baseline.');
  }

  const { dataset, warnings } = mergeAndValidateDataset(curatedRaw, patches, previousRaw);
  for (const warning of warnings) {
    console.warn(`[data-pipeline] WARNING: ${warning}`);
  }

  // Log summary of airlines whose equipped counts advanced vs curated baseline
  const updatedAirlines: string[] = [];
  for (const [iata, record] of Object.entries(dataset.airlines)) {
    const baseEq = curatedBaseline.airlines[iata]?.fleetTotals?.equipped ?? 0;
    const nextEq = record.fleetTotals?.equipped ?? 0;
    if (nextEq !== baseEq) {
      updatedAirlines.push(`${iata}: ${baseEq} -> ${nextEq}`);
    }
  }
  if (updatedAirlines.length > 0) {
    console.log(`[data-pipeline] Live fleet updates applied: ${updatedAirlines.join(', ')}`);
  }

  const serialized = `${JSON.stringify(dataset, null, 2)}\n`;
  await mkdir(path.dirname(bundledOutputPath), { recursive: true });
  await mkdir(path.dirname(cdnOutputPath), { recursive: true });
  await writeFile(bundledOutputPath, serialized, 'utf8');
  await writeFile(cdnOutputPath, serialized, 'utf8');

  console.log(
    `[data-pipeline] Wrote validated dataset (${Object.keys(dataset.airlines).length} airlines, dataAsOf=${dataset.dataAsOf}) to:\n  - ${bundledOutputPath}\n  - ${cdnOutputPath}`,
  );
}

main().catch((err) => {
  console.error('[data-pipeline] Build failed:', err);
  process.exit(1);
});
