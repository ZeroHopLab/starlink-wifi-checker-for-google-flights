import type {
  AircraftFleetStats,
  AirlineStarlinkRecord,
  EstimateBasis,
  EstimateTier,
  FlightItineraryInput,
  FlightLegInput,
  ItineraryEstimate,
  LegEstimate,
  StarlinkDataset,
} from '../../../shared/schema.js';
import { normalizeAircraft, type NormalizedAircraft } from './aircraft-normalizer.js';
import { resolveOperatingCarrier } from './carrier-normalizer.js';
import {
  buildLiveCheckLink,
  isDepartureNearTerm,
  type LiveTailVerificationResult,
} from './live-tail-provider.js';

export interface EstimateOptions {
  now?: Date;
  liveVerifications?: Record<string, LiveTailVerificationResult>;
}

export function classifyTier(
  probability: number | null,
  basis: EstimateBasis,
): EstimateTier {
  if (basis === 'coming_soon') return 'coming_soon';
  if (basis === 'no_starlink') return 'none';
  if (probability === null) return 'unknown';
  if (probability >= 0.995) return 'confirmed';
  if (probability >= 0.7) return 'high';
  if (probability >= 0.3) return 'moderate';
  if (probability > 0) return 'low';
  return 'none';
}

function aggregateFleetEntries(entries: AircraftFleetStats[]): {
  equipped: number;
  total: number;
  allComingSoon: boolean;
  allNotPlanned: boolean;
} {
  let equipped = 0;
  let total = 0;
  let allComingSoon = entries.length > 0;
  let allNotPlanned = entries.length > 0;

  for (const e of entries) {
    equipped += e.equipped;
    total += e.total;
    if (e.status !== 'coming_soon') allComingSoon = false;
    if (e.status !== 'not_planned') allNotPlanned = false;
  }

  return { equipped, total, allComingSoon, allNotPlanned };
}

function matchAircraftInFleet(
  record: AirlineStarlinkRecord,
  aircraft: NormalizedAircraft | null,
): {
  basis: EstimateBasis;
  basisLabel: string;
  equipped: number;
  total: number;
  matchedLabel: string;
  notes?: string;
  allComingSoon: boolean;
  allNotPlanned: boolean;
} | null {
  if (aircraft && record.fleet.length > 0) {
    // 1. Exact variant match (e.g., B737-MAX8, B787-8, A321XLR)
    if (aircraft.variant) {
      const exactMatches = record.fleet.filter((f) => f.variant === aircraft.variant);
      if (exactMatches.length > 0) {
        const agg = aggregateFleetEntries(exactMatches);
        return {
          basis: 'exact_variant',
          basisLabel: 'Exact aircraft model',
          equipped: agg.equipped,
          total: agg.total,
          matchedLabel: exactMatches[0]!.label,
          notes: exactMatches[0]!.notes,
          allComingSoon: agg.allComingSoon,
          allNotPlanned: agg.allNotPlanned,
        };
      }
    }

    // 2. Subfamily match (e.g., B737-MAX vs B737-NG, A320-NEO vs A320-CEO)
    if (aircraft.subfamily) {
      const subMatches = record.fleet.filter((f) => f.subfamily === aircraft.subfamily);
      if (subMatches.length > 0) {
        const agg = aggregateFleetEntries(subMatches);
        return {
          basis: 'aircraft_subfamily',
          basisLabel: 'Aircraft series',
          equipped: agg.equipped,
          total: agg.total,
          matchedLabel: subMatches.length === 1 ? subMatches[0]!.label : aircraft.displayLabel,
          notes: subMatches.length === 1 ? subMatches[0]!.notes : undefined,
          allComingSoon: agg.allComingSoon,
          allNotPlanned: agg.allNotPlanned,
        };
      }
    }

    // 3. Base family rollup (e.g., generic "Boeing 737" -> aggregates all B737 entries)
    const familyMatches = record.fleet.filter((f) => f.baseFamily === aircraft.baseFamily);
    if (familyMatches.length > 0) {
      const agg = aggregateFleetEntries(familyMatches);
      return {
        basis: 'aircraft_family',
        basisLabel: familyMatches.length === 1 ? 'Exact aircraft family' : 'Aircraft family rollup',
        equipped: agg.equipped,
        total: agg.total,
        matchedLabel: familyMatches.length === 1 ? familyMatches[0]!.label : `${aircraft.displayLabel} (all variants)`,
        notes: familyMatches.length === 1 ? familyMatches[0]!.notes : undefined,
        allComingSoon: agg.allComingSoon,
        allNotPlanned: agg.allNotPlanned,
      };
    }
  }

  // 4. Fallback: airline fleet average (aircraft TBD / unmapped type)
  if (record.fleetTotals && record.fleetTotals.total > 0) {
    return {
      basis: 'fleet_average',
      basisLabel: aircraft ? 'Fleet avg (untracked aircraft type)' : 'Aircraft TBD (fleet avg)',
      equipped: record.fleetTotals.equipped,
      total: record.fleetTotals.total,
      matchedLabel: aircraft ? aircraft.displayLabel : `${record.name} fleet average`,
      allComingSoon: false,
      allNotPlanned: false,
    };
  }

  return null;
}

export function estimateLeg(
  leg: FlightLegInput,
  dataset: StarlinkDataset,
  options: EstimateOptions = {},
): LegEstimate {
  const now = options.now ?? new Date();
  const resolved = resolveOperatingCarrier(leg, dataset);
  const parsedAircraft = normalizeAircraft(leg.aircraftRaw);
  const isNearTerm = isDepartureNearTerm(leg.departureDate, 72, now);

  // Phase 2 hook: check live tail verification override if present
  const flightKey = leg.flightNumber?.replace(/\s+/g, '').toUpperCase();
  const liveHit = flightKey ? options.liveVerifications?.[flightKey] : undefined;
  if (liveHit) {
    const probability = liveHit.hasStarlink ? 1 : 0;
    return {
      leg,
      resolvedIata: resolved.iata,
      resolvedCarrierName: resolved.displayName,
      isCodeshare: resolved.isCodeshare,
      probability,
      tier: liveHit.hasStarlink ? 'confirmed' : 'none',
      basis: 'live_tail_verified',
      basisLabel: liveHit.tailNumber
        ? `Assigned tail ${liveHit.tailNumber} (${liveHit.source})`
        : `Verified live (${liveHit.source})`,
      matchedAircraftLabel: parsedAircraft?.displayLabel,
      wifiPricing: resolved.record?.wifiPricing,
      loyaltyProgram: resolved.record?.loyaltyProgram,
      dataUpdatedAt: liveHit.verifiedAt.slice(0, 10),
      isNearTerm: true,
    };
  }

  const record = resolved.record;
  if (!record) {
    return {
      leg,
      resolvedIata: resolved.iata,
      resolvedCarrierName: resolved.displayName,
      isCodeshare: resolved.isCodeshare,
      probability: null,
      tier: 'unknown',
      basis: 'unknown',
      basisLabel: 'Airline not in Starlink dataset',
      matchedAircraftLabel: parsedAircraft?.displayLabel,
      isNearTerm,
    };
  }

  if (record.status === 'none') {
    return {
      leg,
      resolvedIata: record.iata,
      resolvedCarrierName: record.name,
      isCodeshare: resolved.isCodeshare,
      probability: 0,
      tier: 'none',
      basis: 'no_starlink',
      basisLabel: record.alternativeWifi
        ? `No Starlink · ${record.alternativeWifi}`
        : 'Does not offer Starlink',
      matchedAircraftLabel: parsedAircraft?.displayLabel,
      wifiPricing: record.wifiPricing,
      alternativeWifi: record.alternativeWifi,
      notes: record.notes,
      dataUpdatedAt: record.updatedAt,
      isNearTerm,
    };
  }

  if (record.status === 'coming_soon') {
    return {
      leg,
      resolvedIata: record.iata,
      resolvedCarrierName: record.name,
      isCodeshare: resolved.isCodeshare,
      probability: 0,
      tier: 'coming_soon',
      basis: 'coming_soon',
      basisLabel: record.launchWindow
        ? `Starlink coming ${record.launchWindow}`
        : 'Starlink rollout announced',
      matchedAircraftLabel: parsedAircraft?.displayLabel,
      wifiPricing: record.wifiPricing,
      loyaltyProgram: record.loyaltyProgram,
      launchWindow: record.launchWindow,
      alternativeWifi: record.alternativeWifi,
      notes: record.notes,
      dataUpdatedAt: record.updatedAt,
      isNearTerm,
    };
  }

  // Active Starlink airline -> run hierarchical aircraft matching
  const match = matchAircraftInFleet(record, parsedAircraft);
  const liveLink = isNearTerm ? buildLiveCheckLink(record, leg) : null;

  if (!match) {
    return {
      leg,
      resolvedIata: record.iata,
      resolvedCarrierName: record.name,
      isCodeshare: resolved.isCodeshare,
      probability: null,
      tier: 'unknown',
      basis: 'unknown',
      basisLabel: 'Insufficient fleet count data',
      matchedAircraftLabel: parsedAircraft?.displayLabel,
      wifiPricing: record.wifiPricing,
      loyaltyProgram: record.loyaltyProgram,
      notes: record.notes,
      dataUpdatedAt: record.updatedAt,
      liveCheckUrl: liveLink?.url,
      liveCheckLabel: liveLink?.label,
      isNearTerm,
    };
  }

  const probability = match.total > 0 ? match.equipped / match.total : 0;
  let effectiveBasis: EstimateBasis = match.basis;
  let effectiveBasisLabel = match.basisLabel;

  if (probability === 0 && match.allComingSoon) {
    effectiveBasis = 'coming_soon';
    effectiveBasisLabel = `${match.matchedLabel} — Starlink coming soon`;
  } else if (probability === 0 && match.allNotPlanned) {
    effectiveBasis = 'no_starlink';
    effectiveBasisLabel = `${match.matchedLabel} — Not getting Starlink`;
  }

  return {
    leg,
    resolvedIata: record.iata,
    resolvedCarrierName: record.name,
    isCodeshare: resolved.isCodeshare,
    probability,
    tier: classifyTier(probability, effectiveBasis),
    basis: effectiveBasis,
    basisLabel: effectiveBasisLabel,
    matchedAircraftLabel: match.matchedLabel,
    equippedCount: match.equipped,
    totalCount: match.total,
    wifiPricing: record.wifiPricing,
    loyaltyProgram: record.loyaltyProgram,
    notes: match.notes ?? record.notes,
    dataUpdatedAt: record.updatedAt,
    liveCheckUrl: liveLink?.url,
    liveCheckLabel: liveLink?.label,
    isNearTerm,
  };
}

/**
 * Estimates Starlink availability across a full itinerary (1+ legs),
 * weighting multi-leg itineraries by flight duration.
 */
export function estimateItinerary(
  itinerary: FlightItineraryInput,
  dataset: StarlinkDataset,
  options: EstimateOptions = {},
): ItineraryEstimate {
  const legEstimates = itinerary.legs.map((leg) => estimateLeg(leg, dataset, options));

  const knownLegs = legEstimates.filter((l) => l.probability !== null);
  if (knownLegs.length === 0) {
    return {
      weightedProbability: null,
      tier: 'unknown',
      isMixedLegs: false,
      badgeText: 'Starlink ?',
      legs: legEstimates,
      dataAsOf: dataset.dataAsOf,
    };
  }

  // Compute duration-weighted average across known legs (fallback to equal weight = 60m if duration missing)
  let weightedSum = 0;
  let totalWeight = 0;
  let minProb = 1;
  let maxProb = 0;

  for (const est of knownLegs) {
    const p = est.probability!;
    const weight =
      est.leg.durationMinutes && est.leg.durationMinutes > 0 ? est.leg.durationMinutes : 60;
    weightedSum += p * weight;
    totalWeight += weight;
    if (p < minProb) minProb = p;
    if (p > maxProb) maxProb = p;
  }

  const weightedProbability = totalWeight > 0 ? weightedSum / totalWeight : 0;
  const isMixedLegs = legEstimates.length > 1 && maxProb - minProb >= 0.25;

  const allComingSoon = knownLegs.every((l) => l.tier === 'coming_soon');
  const allNone = knownLegs.every((l) => l.tier === 'none');
  const allConfirmed =
    legEstimates.length === knownLegs.length && knownLegs.every((l) => l.tier === 'confirmed');

  let tier: EstimateTier;
  if (allConfirmed) {
    tier = 'confirmed';
  } else if (allComingSoon) {
    tier = 'coming_soon';
  } else if (allNone) {
    tier = 'none';
  } else {
    tier = classifyTier(weightedProbability, 'exact_variant');
  }

  const pct = Math.round(weightedProbability * 100);
  let badgeText: string;
  let badgeSubtext: string | undefined;

  if (tier === 'confirmed') {
    badgeText = 'Starlink 100%';
  } else if (tier === 'coming_soon') {
    const launch = knownLegs.find((l) => l.launchWindow)?.launchWindow;
    badgeText = launch ? `Starlink ${launch}` : 'Starlink Soon';
  } else if (tier === 'none' && pct === 0) {
    badgeText = 'No Starlink';
  } else if (isMixedLegs) {
    badgeText = `Starlink ~${pct}%`;
    badgeSubtext = 'of flight';
  } else {
    const isFleetAvgOnly = knownLegs.every((l) => l.basis === 'fleet_average');
    badgeText = isFleetAvgOnly ? `Starlink ~${pct}%*` : `Starlink ~${pct}%`;
  }

  return {
    weightedProbability,
    tier,
    isMixedLegs,
    badgeText,
    badgeSubtext,
    legs: legEstimates,
    dataAsOf: dataset.dataAsOf,
  };
}
