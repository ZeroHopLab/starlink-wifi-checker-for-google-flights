import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchUnitedFleetRadar } from './sources/united-fleetradar.js';
import { mergeAndValidateDataset, type LiveAirlinePatch } from './merge-and-validate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

async function main(): Promise<void> {
  const skipLive = process.argv.includes('--offline');
  const curatedPath = path.join(repoRoot, 'data-pipeline/curated-airlines.json');
  const bundledOutputPath = path.join(repoRoot, 'shared/data/starlink-fleet.json');
  const cdnOutputPath = path.join(repoRoot, 'data-pipeline/out/starlink-fleet.json');

  const curatedRaw = JSON.parse(await readFile(curatedPath, 'utf8')) as unknown;

  let previousRaw: unknown = undefined;
  try {
    previousRaw = JSON.parse(await readFile(bundledOutputPath, 'utf8')) as unknown;
  } catch {
    // First build — no previous snapshot
  }

  const patches: LiveAirlinePatch[] = [];
  if (!skipLive) {
    console.log('[data-pipeline] Fetching United FleetRadar live stats...');
    const uaLive = await fetchUnitedFleetRadar();
    if (uaLive) {
      console.log(
        `[data-pipeline] United FleetRadar fetched: ${uaLive.fleetTotals.equipped}/${uaLive.fleetTotals.total} across ${uaLive.fleet.length} fleet families (as of ${uaLive.dataAsOf}).`,
      );
      patches.push({
        iata: 'UA',
        dataAsOf: uaLive.dataAsOf,
        fleet: uaLive.fleet,
        fleetTotals: uaLive.fleetTotals,
      });
    } else {
      console.warn('[data-pipeline] United FleetRadar unavailable or changed; falling back to curated baseline.');
    }
  } else {
    console.log('[data-pipeline] Running in --offline mode using curated baseline.');
  }

  const { dataset, warnings } = mergeAndValidateDataset(curatedRaw, patches, previousRaw);
  for (const warning of warnings) {
    console.warn(`[data-pipeline] WARNING: ${warning}`);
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
