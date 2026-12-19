import type { AirlineStarlinkRecord, FlightLegInput, StarlinkDataset } from '../../../shared/schema.js';

export interface ResolvedCarrier {
  iata?: string;
  record?: AirlineStarlinkRecord;
  displayName: string;
  isCodeshare: boolean;
}

const CLEAN_TEXT = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Extracts explicit "Operated by X" or "X DBA Y" operator hints from raw Google Flights labels.
 */
export function extractOperatorHint(rawText?: string): {
  operatedBy?: string;
  dbaBrand?: string;
  primaryBrand?: string;
} {
  if (!rawText) return {};
  const trimmed = rawText.trim();

  // Example: "United · Operated by Lufthansa" or "Operated by Qatar Airways"
  const operatedMatch = trimmed.match(/operated\s+by\s+([^·•|,(\n]+)/i);
  const operatedBy = operatedMatch?.[1]?.trim();

  // Example: "SkyWest DBA United Express" -> dbaBrand = "United Express"
  const dbaMatch = trimmed.match(/\bdba\s+([^·•|,(\n]+)/i);
  const dbaBrand = dbaMatch?.[1]?.trim();

  const primaryBrand = trimmed.split(/[·•|,]/)[0]?.replace(/operated\s+by.*$/i, '').trim();

  return { operatedBy, dbaBrand, primaryBrand };
}

export function extractIataFromFlightNumber(flightNumber?: string): string | undefined {
  if (!flightNumber) return undefined;
  const match = flightNumber.trim().toUpperCase().match(/^([A-Z0-9]{2})\s*\d{1,4}[A-Z]?$/);
  return match?.[1];
}

function buildNameLookup(dataset: StarlinkDataset): Map<string, AirlineStarlinkRecord> {
  const map = new Map<string, AirlineStarlinkRecord>();
  for (const record of Object.values(dataset.airlines)) {
    map.set(CLEAN_TEXT(record.name), record);
    for (const alias of record.aliases) {
      map.set(CLEAN_TEXT(alias), record);
    }
  }
  return map;
}

const lookupCache = new WeakMap<StarlinkDataset, Map<string, AirlineStarlinkRecord>>();

function getNameLookup(dataset: StarlinkDataset): Map<string, AirlineStarlinkRecord> {
  let cached = lookupCache.get(dataset);
  if (!cached) {
    cached = buildNameLookup(dataset);
    lookupCache.set(dataset, cached);
  }
  return cached;
}

function matchByNameOrIata(
  candidate: string | undefined,
  dataset: StarlinkDataset,
): AirlineStarlinkRecord | undefined {
  if (!candidate) return undefined;
  const upper = candidate.trim().toUpperCase();
  if (upper.length === 2 && dataset.airlines[upper]) {
    return dataset.airlines[upper];
  }

  const lookup = getNameLookup(dataset);
  const cleaned = CLEAN_TEXT(candidate);
  if (!cleaned) return undefined;

  const exact = lookup.get(cleaned);
  if (exact) return exact;

  // Check if candidate contains a DBA brand or starts with a known carrier alias
  const { dbaBrand } = extractOperatorHint(candidate);
  if (dbaBrand) {
    const dbaExact = lookup.get(CLEAN_TEXT(dbaBrand));
    if (dbaExact) return dbaExact;
  }

  // Fallback: longest alias match
  // - Aliases >= 4 chars: substring match
  // - 3-letter brand aliases (e.g. "ANA", "TAP"): whole-word prefix only ("ANA Wings", "TAP Express")
  //   so short acronyms never false-match inside unrelated airline names
  let bestMatch: { len: number; record: AirlineStarlinkRecord } | undefined;
  for (const [key, record] of lookup.entries()) {
    const matched =
      key.length >= 4
        ? cleaned.includes(key)
        : key.length === 3 && cleaned.startsWith(`${key} `);
    if (matched && (!bestMatch || key.length > bestMatch.len)) {
      bestMatch = { len: key.length, record };
    }
  }
  return bestMatch?.record;
}

const CONTRACT_REGIONAL_OPERATOR_RE =
  /^(?:skywest|republic|mesa|gojet|endeavor|envoy|piedmont|commuteair|horizon|jazz|psa|air\s+wisconsin)(?:\s+(?:air|airlines|airways|aviation))?$/i;

/**
 * Resolves a flight leg to the actual OPERATING carrier (crucial for codeshares
 * and regional DBA operators like "SkyWest DBA United Express").
 */
export function resolveOperatingCarrier(
  leg: FlightLegInput,
  dataset: StarlinkDataset,
): ResolvedCarrier {
  const flightPrefixIata = extractIataFromFlightNumber(leg.flightNumber);
  const marketingIata = leg.marketingCarrier?.trim().toUpperCase() || flightPrefixIata;
  const rawOperating = leg.operatingCarrier?.trim();

  // 1. Explicit operatingCarrier field (highest priority)
  if (rawOperating) {
    const opRecord = matchByNameOrIata(rawOperating, dataset);
    if (opRecord) {
      const isCodeshare = Boolean(marketingIata && marketingIata !== opRecord.iata);
      return {
        iata: opRecord.iata,
        record: opRecord,
        displayName: opRecord.name,
        isCodeshare,
      };
    }

    // Bare contract regional operator without explicit DBA brand (e.g. "Operated by SkyWest" on UA 5432):
    // regional Starlink equipage follows the contracting mainline brand.
    if (CONTRACT_REGIONAL_OPERATOR_RE.test(rawOperating)) {
      const mktRecord =
        (marketingIata ? dataset.airlines[marketingIata] : undefined) ??
        matchByNameOrIata(leg.carrierName, dataset);
      if (mktRecord) {
        return {
          iata: mktRecord.iata,
          record: mktRecord,
          displayName: mktRecord.name,
          isCodeshare: false,
        };
      }
      if (marketingIata) {
        return {
          iata: marketingIata,
          displayName: rawOperating,
          isCodeshare: false,
        };
      }
    }

    // Operating carrier was explicitly given (e.g. "ANA" or unknown regional) even if not in dataset
    const isUnknownCode = rawOperating.length === 2;
    const isCodeshare = Boolean(
      marketingIata && (!isUnknownCode || marketingIata !== rawOperating.toUpperCase()),
    );
    return {
      iata: isUnknownCode ? rawOperating.toUpperCase() : undefined,
      displayName: rawOperating,
      isCodeshare,
    };
  }

  // 2. Inspect carrierName for "Operated by ..." or "... DBA ..."
  const hints = extractOperatorHint(leg.carrierName);
  if (hints.operatedBy) {
    const opRecord = matchByNameOrIata(hints.operatedBy, dataset);
    if (opRecord) {
      const marketingRecord = matchByNameOrIata(hints.primaryBrand ?? marketingIata, dataset);
      const isCodeshare = Boolean(
        (marketingIata && marketingIata !== opRecord.iata) ||
          (marketingRecord && marketingRecord.iata !== opRecord.iata),
      );
      return {
        iata: opRecord.iata,
        record: opRecord,
        displayName: opRecord.name,
        isCodeshare,
      };
    }
    if (CONTRACT_REGIONAL_OPERATOR_RE.test(hints.operatedBy)) {
      const mktRecord =
        (marketingIata ? dataset.airlines[marketingIata] : undefined) ??
        matchByNameOrIata(hints.primaryBrand, dataset);
      if (mktRecord) {
        return {
          iata: mktRecord.iata,
          record: mktRecord,
          displayName: mktRecord.name,
          isCodeshare: false,
        };
      }
    }
    return {
      displayName: hints.operatedBy,
      isCodeshare: true,
    };
  }

  // 3. Direct match on carrierName (including DBA regional brands like "SkyWest DBA United Express")
  const nameRecord = matchByNameOrIata(leg.carrierName, dataset);
  if (nameRecord) {
    return {
      iata: nameRecord.iata,
      record: nameRecord,
      displayName: nameRecord.name,
      isCodeshare: Boolean(marketingIata && marketingIata !== nameRecord.iata),
    };
  }

  // 4. Fallback to marketingCarrier / flight number IATA prefix
  if (marketingIata) {
    const mktRecord = dataset.airlines[marketingIata];
    if (mktRecord) {
      return {
        iata: mktRecord.iata,
        record: mktRecord,
        displayName: mktRecord.name,
        isCodeshare: false,
      };
    }
  }

  return {
    iata: marketingIata,
    displayName: leg.carrierName?.trim() || marketingIata || 'Unknown Airline',
    isCodeshare: false,
  };
}
