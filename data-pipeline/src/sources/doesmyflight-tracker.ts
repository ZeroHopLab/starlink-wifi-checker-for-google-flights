import { normalizeAircraft } from '../../../extension/src/engine/aircraft-normalizer.js';
import type { LiveAirlinePatch } from '../merge-and-validate.js';

export const DMF_INDEX_URL = 'https://www.doesmyflighthavestarlink.com/airlines';
const DMF_BASE_URL = 'https://www.doesmyflighthavestarlink.com';

const MONTHS: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDmfUpdatedDate(plain: string): string | null {
  const m = plain.match(/Updated\s+(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/i);
  if (!m) return null;
  const mon = MONTHS[m[2]!.slice(0, 3).toLowerCase()];
  if (!mon) return null;
  return `${m[3]}-${mon}-${m[1]!.padStart(2, '0')}`;
}

export interface DmfParsedAirline {
  iata: string;
  dataAsOf: string;
  equippedTotal: number;
  fleetTotal?: number;
  fleetTotalIsApproximate?: boolean;
  byAircraft: Array<{
    rawLabel: string;
    baseFamily: string;
    subfamily?: string;
    variant?: string;
    displayLabel: string;
    equipped: number;
  }>;
  sourceUrl: string;
}

/**
 * Extracts all `/airlines/<slug>` links from the DoesMyFlightHaveStarlink airlines index page.
 */
export function parseDoesMyFlightIndexSlugs(html: string): string[] {
  const slugs = new Set<string>();
  for (const m of html.matchAll(/href="(\/airlines\/[a-z0-9-]+)"/gi)) {
    slugs.add(m[1]!);
  }
  return Array.from(slugs).sort();
}

/**
 * Deterministically parses a single airline detail page from DoesMyFlightHaveStarlink.com
 * into a monotonic forward-progress patch.
 */
export function parseDoesMyFlightAirlineHtml(
  html: string,
  slugPath: string,
  fetchedAt = new Date().toISOString(),
): DmfParsedAirline | null {
  const plain = stripTags(html);

  // Extract canonical 2-character IATA code paired with 3-letter ICAO code, e.g. "BA / BAW" or "UA / UAL" or "5J / CEB"
  const codeMatch = plain.match(/\b([A-Z0-9]{2})\s*\/\s*[A-Z]{3}\b/);
  if (!codeMatch) return null;
  const iata = codeMatch[1]!.toUpperCase();

  const dataAsOf = parseDmfUpdatedDate(plain) ?? fetchedAt.slice(0, 10);

  // Extract fleet equipped / total ratio like "45 / 300+" or "826 / 1536"
  const ratioMatch = plain.match(/(\d+)\s*\/\s*(\d+)(\+?)/);
  const equippedHeader = ratioMatch ? Number(ratioMatch[1]) : 0;
  const fleetTotalHeader = ratioMatch ? Number(ratioMatch[2]) : undefined;
  const fleetTotalIsApproximate = ratioMatch?.[3] === '+';

  // Parse the "Equipped tails by aircraft type" summary table
  const tables = html.match(/<table[\s\S]*?<\/table>/gi) ?? [];
  const summaryTable = tables.find((t) => {
    const txt = stripTags(t);
    return /Aircraft\s+type/i.test(txt) && /Equipped\s+tails/i.test(txt);
  });

  const byAircraft: DmfParsedAirline['byAircraft'] = [];
  if (summaryTable) {
    const rows = summaryTable.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
    for (const row of rows) {
      const cells = Array.from(row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)).map((m) =>
        stripTags(m[1]!),
      );
      if (cells.length < 2) continue;
      const rawLabel = cells[0]!;
      if (!rawLabel || /aircraft\s+type/i.test(rawLabel)) continue;

      const countMatch = cells[1]!.match(/^(\d[\d,]*)/);
      if (!countMatch) continue;
      const equipped = Number(countMatch[1]!.replace(/,/g, ''));
      if (!Number.isInteger(equipped) || equipped <= 0) continue;

      const norm = normalizeAircraft(rawLabel);
      if (!norm) continue;

      byAircraft.push({
        rawLabel,
        baseFamily: norm.baseFamily,
        subfamily: norm.subfamily,
        variant: norm.variant,
        displayLabel: norm.displayLabel,
        equipped,
      });
    }
  }

  const sumByAircraft = byAircraft.reduce((s, r) => s + r.equipped, 0);
  const equippedTotal = Math.max(equippedHeader, sumByAircraft);

  if (equippedTotal <= 0 && byAircraft.length === 0) {
    return null;
  }

  return {
    iata,
    dataAsOf,
    equippedTotal,
    fleetTotal: fleetTotalHeader && fleetTotalHeader >= equippedTotal ? fleetTotalHeader : undefined,
    fleetTotalIsApproximate,
    byAircraft,
    sourceUrl: `${DMF_BASE_URL}${slugPath}`,
  };
}

export function toMonotonicPatch(parsed: DmfParsedAirline): LiveAirlinePatch {
  return {
    iata: parsed.iata,
    dataAsOf: parsed.dataAsOf,
    mode: 'monotonic',
    fleet: parsed.byAircraft.map((item) => ({
      baseFamily: item.baseFamily,
      subfamily: item.subfamily,
      variant: item.variant,
      label: item.displayLabel,
      equipped: item.equipped,
      total: item.equipped, // Monotonic merge preserves curated fleet totals when higher
      status: 'installing',
      source: 'DoesMyFlightHaveStarlink',
      updatedAt: parsed.dataAsOf,
    })),
    fleetTotals: {
      equipped: parsed.equippedTotal,
      total: parsed.fleetTotal ?? parsed.equippedTotal,
    },
    fleetTotalIsApproximate: parsed.fleetTotalIsApproximate,
    sourceUrl: parsed.sourceUrl,
  };
}

/**
 * Fetches multi-airline Starlink fleet updates from DoesMyFlightHaveStarlink.com
 * with polite bounded concurrency and per-request timeouts.
 */
export async function fetchDoesMyFlightStarlinkAll(
  skipIatas: Set<string> = new Set(),
  allowedIatas?: Set<string>,
): Promise<LiveAirlinePatch[]> {
  try {
    const idxRes = await fetch(DMF_INDEX_URL, {
      headers: {
        'User-Agent': 'StarlinkWiFiCheckerDataPipeline/1.0 (+https://github.com/ZeroHopLab)',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!idxRes.ok) return [];
    const idxHtml = await idxRes.text();
    const slugs = parseDoesMyFlightIndexSlugs(idxHtml);
    if (slugs.length === 0) return [];

    const patches: LiveAirlinePatch[] = [];
    const seenIatas = new Set<string>();
    const concurrency = 4;

    for (let i = 0; i < slugs.length; i += concurrency) {
      const batch = slugs.slice(i, i + concurrency);
      const results = await Promise.all(
        batch.map(async (slug) => {
          try {
            const res = await fetch(`${DMF_BASE_URL}${slug}`, {
              headers: {
                'User-Agent':
                  'StarlinkWiFiCheckerDataPipeline/1.0 (+https://github.com/ZeroHopLab)',
                Accept: 'text/html,application/xhtml+xml',
              },
              signal: AbortSignal.timeout(12_000),
            });
            if (!res.ok) return null;
            const html = await res.text();
            return parseDoesMyFlightAirlineHtml(html, slug);
          } catch {
            return null;
          }
        }),
      );

      for (const parsed of results) {
        if (!parsed) continue;
        if (skipIatas.has(parsed.iata)) continue;
        if (allowedIatas && !allowedIatas.has(parsed.iata)) continue;
        if (seenIatas.has(parsed.iata)) continue;
        seenIatas.add(parsed.iata);
        patches.push(toMonotonicPatch(parsed));
      }
    }

    return patches;
  } catch {
    return [];
  }
}
