import type { AircraftFleetStats } from '../../../shared/schema.js';

export interface UnitedScrapeResult {
  fetchedAt: string;
  dataAsOf: string;
  fleet: AircraftFleetStats[];
  fleetTotals: { equipped: number; total: number };
}

const FLEET_FAMILY_MAP: Record<
  string,
  { baseFamily: string; subfamily?: string; variant?: string; label: string }
> = {
  'CRJ-550': { baseFamily: 'CRJ550', variant: 'CRJ550', label: 'CRJ-550 (United Express)' },
  'E-175': { baseFamily: 'E175', variant: 'E175', label: 'Embraer 175 (United Express)' },
  'A321': { baseFamily: 'A321', subfamily: 'A321-NEO', variant: 'A321NEO', label: 'Airbus A321neo' },
  'B737': { baseFamily: 'B737', subfamily: 'B737-NG', label: 'Boeing 737 (700/800/900)' },
  'B737 MAX': { baseFamily: 'B737', subfamily: 'B737-MAX', label: 'Boeing 737 MAX (MAX 8/9)' },
  'B777': { baseFamily: 'B777', label: 'Boeing 777' },
  'B787': { baseFamily: 'B787', label: 'Boeing 787 Dreamliner' },
  'B767': { baseFamily: 'B767', label: 'Boeing 767' },
  'A319': { baseFamily: 'A319', label: 'Airbus A319' },
  'A320': { baseFamily: 'A320', label: 'Airbus A320' },
  'B757': { baseFamily: 'B757', label: 'Boeing 757' },
};

/**
 * Parses United FleetRadar text/HTML content into structured aircraft fleet stats.
 * Exported separately from the network fetch so unit tests can verify parsing deterministically.
 */
export function parseUnitedFleetRadarText(
  rawText: string,
  fetchedAt = new Date().toISOString(),
): UnitedScrapeResult | null {
  const plain = rawText
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&nbsp;/g, ' ');

  const dataAsOf = extractDate(plain) ?? fetchedAt.slice(0, 10);
  const fleet: AircraftFleetStats[] = [];

  for (const [token, meta] of Object.entries(FLEET_FAMILY_MAP)) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Match installed format: e.g. "B737 MAX ... 34% ... 107 of 316 installed"
    const installedRegex = new RegExp(
      `(?:^|\\n)\\s*${escaped}\\s*(?:\\n|\\s)+\\d+%\\s*(?:\\n|\\s)+(\\d+)\\s+of\\s+(\\d+)\\s+installed`,
      'i',
    );
    const installedMatch = plain.match(installedRegex);
    if (installedMatch) {
      const equipped = Number(installedMatch[1]);
      const total = Number(installedMatch[2]);
      if (Number.isInteger(equipped) && Number.isInteger(total) && total > 0 && equipped <= total) {
        fleet.push({
          ...meta,
          equipped,
          total,
          status: equipped >= total ? 'complete' : 'installing',
          source: 'United FleetRadar',
          updatedAt: dataAsOf,
        });
        continue;
      }
    }

    // Match coming soon format: e.g. "A319 ... Coming soon ... 72 aircraft"
    const comingSoonRegex = new RegExp(
      `(?:^|\\n)\\s*${escaped}\\s*(?:\\n|\\s)+Coming\\s+soon\\s*(?:\\n|\\s)+(\\d+)\\s+aircraft`,
      'i',
    );
    const soonMatch = plain.match(comingSoonRegex);
    if (soonMatch) {
      const total = Number(soonMatch[1]);
      if (Number.isInteger(total) && total > 0) {
        fleet.push({
          ...meta,
          equipped: 0,
          total,
          status: 'coming_soon',
          source: 'United FleetRadar',
          updatedAt: dataAsOf,
        });
      }
    }
  }

  // Require at least 6 matched fleet rows to consider scrape structurally intact.
  if (fleet.length < 6) {
    return null;
  }

  const equippedTotal = fleet.reduce((sum, item) => sum + item.equipped, 0);
  const fleetTotal = fleet.reduce((sum, item) => sum + item.total, 0);

  return {
    fetchedAt,
    dataAsOf,
    fleet,
    fleetTotals: {
      equipped: equippedTotal,
      total: fleetTotal,
    },
  };
}

function extractDate(plain: string): string | null {
  const match = plain.match(/Last updated:\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})/i);
  if (!match) return null;
  const month = match[1]!.padStart(2, '0');
  const day = match[2]!.padStart(2, '0');
  const yearRaw = match[3]!;
  const year = yearRaw.length === 2 ? `20${yearRaw}` : yearRaw;
  return `${year}-${month}-${day}`;
}

export async function fetchUnitedFleetRadar(): Promise<UnitedScrapeResult | null> {
  try {
    const response = await fetch('https://fleetradar.united.com/program/starlink', {
      headers: {
        'User-Agent': 'GoogleFlightsStarlinkDataPipeline/1.0 (+https://github.com)',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      return null;
    }
    const html = await response.text();
    return parseUnitedFleetRadarText(html);
  } catch {
    return null;
  }
}
