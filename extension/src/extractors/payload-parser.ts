import type { FlightItineraryInput, FlightLegInput } from '../../../shared/schema.js';

const IATA_AIRPORT_RE = /^[A-Z]{3}$/;
const IATA_CARRIER_RE = /^[A-Z0-9]{2}$/;
const AIRCRAFT_HINT_RE =
  /\b(?:boeing|airbus|embraer|canadair|bombardier|crj|atr[\s-]*\d+|dash\s*8|de\s*havilland|q400|a3[12358]\d(?:neo|xlr|lr|ceo)?|a220|b?7[1345678]\d|e1[479]\d|erj[\s-]?\d+)\b/i;

function isDateTuple(val: unknown): val is [number, number, number] {
  if (!Array.isArray(val) || val.length < 3) return false;
  const [y, m, d] = val;
  return (
    typeof y === 'number' &&
    Number.isInteger(y) &&
    y >= 2024 &&
    y <= 2035 &&
    typeof m === 'number' &&
    Number.isInteger(m) &&
    m >= 1 &&
    m <= 12 &&
    typeof d === 'number' &&
    Number.isInteger(d) &&
    d >= 1 &&
    d <= 31
  );
}

interface ParsedTimeTuple {
  hour: number;
  minute: number;
}

/**
 * Parses Google Flights protobuf-JSON time tuples:
 * - `[hh, mm]` (standard)
 * - `[hh]` or `[hh, null]` (on the hour, mm = 0)
 * - `[null, mm]` (midnight hour 00:mm, since proto3 omits default 0)
 * - `[null]`, `[null, null]`, `[0]`, or `[]` (exact midnight 00:00; empty/all-null tuples only accepted in canonical time slots)
 */
function parseTimeTuple(val: unknown, allowEmptyTuple = false): ParsedTimeTuple | null {
  if (!Array.isArray(val) || val.length > 2) return null;

  if (val.length === 0) {
    return allowEmptyTuple ? { hour: 0, minute: 0 } : null;
  }

  const [h, m] = val;

  if (h === null && (m === undefined || m === null)) {
    return allowEmptyTuple ? { hour: 0, minute: 0 } : null;
  }

  let hour: number;
  if (h === null) {
    hour = 0;
  } else if (typeof h === 'number' && Number.isInteger(h) && h >= 0 && h <= 23) {
    hour = h;
  } else {
    return null;
  }

  let minute: number;
  if (m === undefined || m === null) {
    minute = 0;
  } else if (typeof m === 'number' && Number.isInteger(m) && m >= 0 && m <= 59) {
    minute = m;
  } else {
    return null;
  }

  return { hour, minute };
}

function formatTimeTuple(t: ParsedTimeTuple): string {
  const h = String(t.hour).padStart(2, '0');
  const m = String(t.minute).padStart(2, '0');
  return `${h}:${m}`;
}

function formatDateTuple(d: [number, number, number]): string {
  return `${d[0]}-${String(d[1]).padStart(2, '0')}-${String(d[2]).padStart(2, '0')}`;
}

/**
 * Attempts to parse a single Google Flights leg array using canonical slot detection
 * with safe structural fallbacks so minor index shifts don't break extraction while
 * carrier names at leg[0..2] or flag arrays at leg[7]/leg[9]/leg[12]/leg[18] never corrupt routes or times.
 */
export function tryParseLegArray(arr: unknown): FlightLegInput | null {
  if (!Array.isArray(arr) || arr.length < 12 || arr.length > 45) return null;

  // Prefer canonical airport slots [3] & [6] (live Google Flights) or [3] & [5] (compact test/legacy layout),
  // and start fallback airport scanning at index 3 so 3-letter operating carriers in leg[0..2]
  // (e.g. KLM, SAS, ANA, JAL, TAP, LOT, JSX) can never hijack origin/destination.
  let originIdx = -1;
  let destIdx = -1;
  let origin = '';
  let destination = '';

  const s3 = arr[3];
  const s5 = arr[5];
  const s6 = arr[6];
  if (typeof s3 === 'string' && IATA_AIRPORT_RE.test(s3)) {
    if (typeof s6 === 'string' && IATA_AIRPORT_RE.test(s6)) {
      originIdx = 3;
      destIdx = 6;
      origin = s3;
      destination = s6;
    } else if (typeof s5 === 'string' && IATA_AIRPORT_RE.test(s5)) {
      originIdx = 3;
      destIdx = 5;
      origin = s3;
      destination = s5;
    }
  }

  if (originIdx === -1 || destIdx === -1) {
    const airportIndices: Array<{ idx: number; code: string }> = [];
    for (let i = 3; i < Math.min(arr.length, 15); i++) {
      const v = arr[i];
      if (typeof v === 'string' && IATA_AIRPORT_RE.test(v)) {
        airportIndices.push({ idx: i, code: v });
      }
    }
    if (airportIndices.length < 2) return null;
    originIdx = airportIndices[0]!.idx;
    origin = airportIndices[0]!.code;
    destIdx = airportIndices[1]!.idx;
    destination = airportIndices[1]!.code;
  }

  if (origin === destination) return null;

  // When origin/dest sit at canonical indices (3 and 5/6), read departureTime strictly from arr[8]
  // and arrivalTime strictly from arr[10] so null/invalid dep never shifts arrival into departure
  // and nearby flag arrays ([1], [0, 1], [null]) at indices 7, 9, 11, 12 are never misread as times.
  const isCanonicalLayout = originIdx === 3 && (destIdx === 5 || destIdx === 6);
  let depTuple: ParsedTimeTuple | null = isCanonicalLayout ? parseTimeTuple(arr[8], true) : null;
  let arrTuple: ParsedTimeTuple | null = isCanonicalLayout ? parseTimeTuple(arr[10], true) : null;

  const timeWindowEnd = Math.min(arr.length - 1, Math.min(14, destIdx + 6));
  const fallbackTimeTuples: ParsedTimeTuple[] = [];
  let departureDate: string | undefined;
  let durationMinutes: number | undefined;
  let aircraftRaw: string | undefined;
  let marketingCarrier: string | undefined;
  let operatingCarrier: string | undefined;
  let carrierName: string | undefined;
  let flightNumber: string | undefined;

  for (let i = 0; i < arr.length; i++) {
    const val = arr[i];

    if (!departureDate && isDateTuple(val)) {
      departureDate = formatDateTuple(val);
      continue;
    }

    if (!isCanonicalLayout && i > destIdx && i <= timeWindowEnd && fallbackTimeTuples.length < 2) {
      const parsedTime = parseTimeTuple(val, false);
      if (parsedTime) {
        fallbackTimeTuples.push(parsedTime);
        continue;
      }
    }

    // Duration in minutes typically appears after times/dates as an integer between 20 and 1200
    if (
      durationMinutes === undefined &&
      typeof val === 'number' &&
      Number.isInteger(val) &&
      val >= 20 &&
      val <= 1200 &&
      i >= 8 &&
      i <= 16
    ) {
      durationMinutes = val;
      continue;
    }

    // Aircraft string (e.g. "Boeing 737 MAX 9", "Airbus A321neo", "Embraer 175", "ATR-72-600")
    if (!aircraftRaw && typeof val === 'string' && val.length >= 4 && val.length <= 64 && AIRCRAFT_HINT_RE.test(val)) {
      aircraftRaw = val.trim();
      continue;
    }

    // Flight number tuple: e.g. ["UA", "1234", null, "United"]
    if (
      !flightNumber &&
      Array.isArray(val) &&
      val.length >= 2 &&
      typeof val[0] === 'string' &&
      IATA_CARRIER_RE.test(val[0]) &&
      (typeof val[1] === 'string' || typeof val[1] === 'number') &&
      /^\d{1,4}$/.test(String(val[1]))
    ) {
      marketingCarrier = val[0];
      flightNumber = `${val[0]} ${val[1]}`;
      if (typeof val[3] === 'string' && val[3].trim().length > 1) {
        carrierName = val[3].trim();
      }
      continue;
    }

    // Operating carrier / DBA label often sits near index 2 or after flight tuple
    if (
      typeof val === 'string' &&
      val.length >= 3 &&
      val.length <= 80 &&
      /\b(?:dba|operated by|express|airlines|airways|aviation|skywest|horizon|republic|mesa|gojet|jazz)\b/i.test(val)
    ) {
      if (!operatingCarrier) {
        operatingCarrier = val.trim();
      }
    }
  }

  if (!isCanonicalLayout) {
    depTuple = fallbackTimeTuples[0] ?? null;
    arrTuple = fallbackTimeTuples[1] ?? null;
  }

  const parsedTimeCount = (depTuple ? 1 : 0) + (arrTuple ? 1 : 0);

  // Must have at least flight number OR aircraft model + times to avoid false positives
  if (!flightNumber && !aircraftRaw) return null;
  if (parsedTimeCount < 2 && !flightNumber) return null;

  return {
    origin,
    destination,
    departureDate,
    departureTime: depTuple ? formatTimeTuple(depTuple) : undefined,
    arrivalTime: arrTuple ? formatTimeTuple(arrTuple) : undefined,
    durationMinutes,
    aircraftRaw,
    marketingCarrier,
    operatingCarrier,
    carrierName: carrierName ?? operatingCarrier,
    flightNumber,
  };
}

/**
 * Recursively walks parsed JSON trees to extract flight itineraries (groups of 1-4 legs).
 */
export function extractItinerariesFromTree(
  root: unknown,
  source: 'payload' | 'ssr' = 'payload',
): FlightItineraryInput[] {
  const results: FlightItineraryInput[] = [];
  const seenIds = new Set<string>();

  function walk(node: unknown, depth: number): void {
    if (depth > 24 || !Array.isArray(node)) return;

    // Check if this array is a list of 1..5 legs
    if (node.length >= 1 && node.length <= 5 && Array.isArray(node[0])) {
      const parsedLegs: FlightLegInput[] = [];
      let allValid = true;
      for (const item of node) {
        const leg = tryParseLegArray(item);
        if (!leg) {
          allValid = false;
          break;
        }
        parsedLegs.push(leg);
      }

      if (allValid && parsedLegs.length > 0) {
        const first = parsedLegs[0]!;
        const last = parsedLegs[parsedLegs.length - 1]!;
        const key = parsedLegs
          .map(
            (l) =>
              `${l.origin ?? ''}-${l.destination ?? ''}-${l.departureDate ?? ''}-${l.departureTime ?? ''}-${l.flightNumber ?? l.aircraftRaw ?? ''}`,
          )
          .join('|');

        if (!seenIds.has(key)) {
          seenIds.add(key);
          const totalDuration = parsedLegs.reduce((sum, l) => sum + (l.durationMinutes ?? 0), 0);
          results.push({
            id: key,
            source,
            legs: parsedLegs,
            totalDurationMinutes: totalDuration > 0 ? totalDuration : undefined,
            stops: Math.max(0, parsedLegs.length - 1),
            departureTime: first.departureTime,
            arrivalTime: last.arrivalTime,
            origin: first.origin,
            destination: last.destination,
          });
        }
        return; // Don't recurse inside parsed legs
      }
    }

    for (const child of node) {
      if (Array.isArray(child)) {
        walk(child, depth + 1);
      }
    }
  }

  walk(root, 0);
  return results;
}

/**
 * Parses a raw Google Flights `batchexecute` HTTP response body.
 */
export function parseBatchExecuteResponse(rawBody: string): FlightItineraryInput[] {
  const cleaned = rawBody.replace(/^\)\]\}'\s*\n?/, '');
  const itineraries: FlightItineraryInput[] = [];
  const seen = new Set<string>();

  // Google batchexecute sends newline-delimited chunks (some numeric byte lengths, some JSON arrays)
  const lines = cleaned.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('[')) continue;

    let outer: unknown;
    try {
      outer = JSON.parse(trimmed);
    } catch {
      continue;
    }

    if (!Array.isArray(outer)) continue;

    for (const envelope of outer) {
      if (!Array.isArray(envelope)) continue;
      // Standard wrb.fr envelope: ["wrb.fr", rpcId, "<escaped JSON>", ...]
      const innerPayload = typeof envelope[2] === 'string' ? envelope[2] : null;
      if (!innerPayload) continue;

      try {
        const innerTree = JSON.parse(innerPayload) as unknown;
        const found = extractItinerariesFromTree(innerTree, 'payload');
        for (const it of found) {
          if (!seen.has(it.id)) {
            seen.add(it.id);
            itineraries.push(it);
          }
        }
      } catch {
        // Ignore non-JSON inner envelopes
      }
    }
  }

  return itineraries;
}

/**
 * Extracts a balanced JSON array substring starting at `openBracketIdx`,
 * safely respecting string literals and escaped quotes so trailing JS object
 * properties like `, sideChannel: {}}` never break JSON.parse.
 */
export function extractBalancedJsonArray(text: string, openBracketIdx: number): string | null {
  if (text[openBracketIdx] !== '[') return null;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = openBracketIdx; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        return text.slice(openBracketIdx, i + 1);
      }
    }
  }
  return null;
}

/**
 * Passively extracts flight itineraries from an inline Google Flights
 * `AF_initDataCallback({key: 'ds:...', data: [...], sideChannel: {}})` script body.
 */
export function parseAfInitDataScript(scriptText: string): FlightItineraryInput[] {
  if (!scriptText.includes('AF_initDataCallback')) return [];
  const dataMatch = scriptText.match(/\bdata\s*:\s*\[/);
  if (!dataMatch || dataMatch.index === undefined) return [];

  const bracketIdx = scriptText.indexOf('[', dataMatch.index);
  if (bracketIdx === -1) return [];

  const jsonArrayStr = extractBalancedJsonArray(scriptText, bracketIdx);
  if (!jsonArrayStr) return [];

  try {
    const tree = JSON.parse(jsonArrayStr) as unknown;
    return extractItinerariesFromTree(tree, 'ssr');
  } catch {
    return [];
  }
}
