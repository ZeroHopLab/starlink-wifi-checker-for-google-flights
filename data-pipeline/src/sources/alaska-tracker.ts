import type { AircraftFleetStats } from '../../../shared/schema.js';
import { normalizeAircraft } from '../../../extension/src/engine/aircraft-normalizer.js';
import type { LiveAirlinePatch } from '../merge-and-validate.js';

export const ALASKA_TRACKER_URL =
  'https://news.alaskaair.com/alaska-airlines-wifi-connectivity/';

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
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#8211;|&ndash;|&#8212;|&mdash;/gi, '-')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAlaskaUpdatedDate(plain: string): string | null {
  const m = plain.match(/updated\s+on\s+([A-Za-z]{3,9})\.?\s+(\d{1,2}),\s+(\d{4})/i);
  if (!m) return null;
  const mon = MONTHS[m[1]!.slice(0, 3).toLowerCase()];
  if (!mon) return null;
  const day = m[2]!.padStart(2, '0');
  return `${m[3]}-${mon}-${day}`;
}

function parseCountCell(raw: string): { value: number; isComplete: boolean } {
  const clean = raw.trim();
  if (/update\s+complete|complete/i.test(clean)) {
    return { value: 0, isComplete: true };
  }
  const numMatch = clean.match(/(\d[\d,]*)/);
  if (!numMatch) {
    return { value: 0, isComplete: false };
  }
  return { value: Number(numMatch[1]!.replace(/,/g, '')), isComplete: false };
}

/**
 * Parses Alaska Airlines' official Starlink installation progress HTML table into
 * authoritative patches for Alaska Airlines (`AS`) and Hawaiian Airlines (`HA`).
 */
export function parseAlaskaTrackerHtml(
  html: string,
  fetchedAt = new Date().toISOString(),
): LiveAirlinePatch[] {
  const plain = stripTags(html);
  const dataAsOf = parseAlaskaUpdatedDate(plain) ?? fetchedAt.slice(0, 10);

  const tables = html.match(/<table[\s\S]*?<\/table>/gi) ?? [];
  const targetTable = tables.find((t) => {
    const txt = stripTags(t);
    return /Aircraft\s+type/i.test(txt) && /Connected/i.test(txt) && /Pending/i.test(txt);
  });
  if (!targetTable) return [];

  const asFleet: AircraftFleetStats[] = [];
  const haFleet: AircraftFleetStats[] = [];

  const rows = targetTable.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
  for (const row of rows) {
    const cells = Array.from(row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)).map((m) =>
      stripTags(m[1]!),
    );
    if (cells.length < 3) continue;
    const rawType = cells[0]!;
    if (!rawType || /aircraft\s+type/i.test(rawType)) continue;

    const norm = normalizeAircraft(rawType);
    if (!norm) continue;

    const conn = parseCountCell(cells[1]!);
    const pend = parseCountCell(cells[2]!);
    const equipped = conn.value;
    const total = pend.isComplete ? equipped : equipped + pend.value;
    if (total <= 0) continue;

    const entry: AircraftFleetStats = {
      baseFamily: norm.baseFamily,
      subfamily: norm.subfamily,
      variant: norm.variant,
      label: rawType,
      equipped,
      total,
      status: equipped >= total ? 'complete' : equipped > 0 ? 'installing' : 'coming_soon',
      source: 'Alaska Airlines Official Tracker',
      updatedAt: dataAsOf,
    };

    // Alaska's official tracker reports Hawaiian's Airbus A321neo & A330 fleets alongside Alaska's Boeing/Embraer fleets
    if (norm.baseFamily === 'A321' || norm.baseFamily === 'A330') {
      haFleet.push(entry);
    } else {
      asFleet.push(entry);
    }
  }

  const patches: LiveAirlinePatch[] = [];
  if (asFleet.length >= 4) {
    patches.push({
      iata: 'AS',
      dataAsOf,
      mode: 'authoritative',
      fleet: asFleet,
      fleetTotals: {
        equipped: asFleet.reduce((s, f) => s + f.equipped, 0),
        total: asFleet.reduce((s, f) => s + f.total, 0),
      },
      sourceUrl: ALASKA_TRACKER_URL,
    });
  }

  if (haFleet.length >= 2) {
    patches.push({
      iata: 'HA',
      dataAsOf,
      mode: 'authoritative',
      fleet: haFleet,
      fleetTotals: {
        equipped: haFleet.reduce((s, f) => s + f.equipped, 0),
        total: haFleet.reduce((s, f) => s + f.total, 0),
      },
      sourceUrl: ALASKA_TRACKER_URL,
    });
  }

  return patches;
}

export async function fetchAlaskaTracker(): Promise<LiveAirlinePatch[]> {
  try {
    const res = await fetch(ALASKA_TRACKER_URL, {
      headers: {
        'User-Agent': 'StarlinkWiFiCheckerDataPipeline/1.0 (+https://github.com/ZeroHopLab)',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return [];
    const html = await res.text();
    return parseAlaskaTrackerHtml(html);
  } catch {
    return [];
  }
}
