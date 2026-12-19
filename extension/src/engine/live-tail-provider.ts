import type { AirlineStarlinkRecord, FlightLegInput } from '../../../shared/schema.js';

export interface LiveTailVerificationResult {
  flightNumber: string;
  date: string;
  tailNumber?: string;
  hasStarlink: boolean;
  verifiedAt: string;
  source: string;
}

/**
 * Phase 2 extension point: an edge-cached Cloudflare Worker or live tracker
 * implementation can fulfill this interface without changing estimator or UI code.
 */
export interface LiveTailProvider {
  lookup(flightNumber: string, departureDate: string): Promise<LiveTailVerificationResult | null>;
}

/**
 * Returns true if the leg's departure date is within the live tail-assignment window
 * (from 6 hours ago up to `windowHours` ahead, default 72 hours).
 */
export function isDepartureNearTerm(
  departureDate?: string,
  windowHours = 72,
  now = new Date(),
): boolean {
  if (!departureDate) return false;
  const trimmed = departureDate.trim();
  if (!trimmed) return false;

  // Date-only format "YYYY-MM-DD" -> interpret at local noon so day-boundary math is stable
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T12:00:00` : trimmed;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return false;

  const diffHours = (parsed.getTime() - now.getTime()) / (1000 * 60 * 60);
  return diffHours >= -12 && diffHours <= windowHours + 12;
}

/**
 * Builds a Phase 1 deep-link to check the exact assigned aircraft for <=72h flights.
 */
export function buildLiveCheckLink(
  record: AirlineStarlinkRecord | undefined,
  leg: FlightLegInput,
): { url: string; label: string } | null {
  if (!record || record.status !== 'active' || !record.liveTrackerUrlTemplate) {
    return null;
  }

  const flightClean = (leg.flightNumber ?? '').replace(/\s+/g, '');
  const dateClean = (leg.departureDate ?? '').slice(0, 10);

  const url = record.liveTrackerUrlTemplate
    .replace('{flightNumber}', encodeURIComponent(flightClean))
    .replace('{date}', encodeURIComponent(dateClean));

  const label =
    record.iata === 'UA'
      ? 'Verify exact plane on United FleetRadar (≤72h)'
      : `Check live ${record.name} tracker (≤72h)`;

  return { url, label };
}
