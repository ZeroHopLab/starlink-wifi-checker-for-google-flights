import { z } from 'zod';

export const WifiPricingSchema = z.enum([
  'free_no_login',
  'free_loyalty_login',
  'paid',
  'varies',
  'none',
]);

export type WifiPricing = z.infer<typeof WifiPricingSchema>;

export const CarrierStatusSchema = z.enum([
  'active',
  'coming_soon',
  'none',
]);

export type CarrierStatus = z.infer<typeof CarrierStatusSchema>;

export const FleetEntryStatusSchema = z.enum([
  'complete',
  'installing',
  'coming_soon',
  'not_planned',
]);

export type FleetEntryStatus = z.infer<typeof FleetEntryStatusSchema>;

export const AircraftFleetStatsSchema = z.object({
  /** Broad aircraft family (e.g., "B737", "A320", "A321", "B787", "E175"). */
  baseFamily: z.string().min(1),
  /** More specific subfamily when rollout splits NG/MAX or ceo/neo (e.g., "B737-MAX", "A320-NEO"). */
  subfamily: z.string().min(1).optional(),
  /** Exact aircraft variant key (e.g., "B737-MAX9", "B787-8", "A321XLR"). */
  variant: z.string().min(1).optional(),
  /** Human-readable display label for tooltips. */
  label: z.string().min(1),
  equipped: z.number().int().min(0),
  total: z.number().int().min(1),
  status: FleetEntryStatusSchema,
  notes: z.string().optional(),
  source: z.string().optional(),
  updatedAt: z.string().optional(),
}).refine((v) => v.equipped <= v.total, {
  message: 'equipped aircraft count cannot exceed total aircraft count',
});

export type AircraftFleetStats = z.infer<typeof AircraftFleetStatsSchema>;

export const AirlineStarlinkRecordSchema = z.object({
  /** 2-character IATA airline code (or synthetic regional key like "AC_JAZZ"). */
  iata: z.string().min(2).max(16),
  name: z.string().min(1),
  /** Alternative names, marketing brands, or regional DBA labels mapped to this carrier. */
  aliases: z.array(z.string()).default([]),
  status: CarrierStatusSchema,
  /** Expected rollout launch window for coming_soon carriers (e.g. "Q1 2027"). */
  launchWindow: z.string().optional(),
  wifiPricing: WifiPricingSchema,
  loyaltyProgram: z.string().optional(),
  /** Competitor Wi-Fi note for non-Starlink airlines (e.g. "Amazon Leo (2028)"). */
  alternativeWifi: z.string().optional(),
  /** Optional deep-link URL template for <=72h assigned-aircraft check. Supports {flightNumber} and {date}. */
  liveTrackerUrlTemplate: z.string().url().optional(),
  /** Aggregate fleet counts used as fallback when aircraft type is unknown/TBD. */
  fleetTotals: z.object({
    equipped: z.number().int().min(0),
    total: z.number().int().min(1),
  }).refine((v) => v.equipped <= v.total, {
    message: 'fleetTotals.equipped cannot exceed fleetTotals.total',
  }).optional(),
  /** Per-aircraft-type Starlink installation breakdown. */
  fleet: z.array(AircraftFleetStatsSchema).default([]),
  /** Special route-based overrides (e.g., Aer Lingus transatlantic = 100%). */
  notes: z.string().optional(),
  sources: z.array(z.string()).default([]),
  updatedAt: z.string().min(1),
});

export type AirlineStarlinkRecord = z.infer<typeof AirlineStarlinkRecordSchema>;

export const StarlinkDatasetSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.string().min(1),
  dataAsOf: z.string().min(1),
  airlines: z.record(z.string(), AirlineStarlinkRecordSchema),
});

export type StarlinkDataset = z.infer<typeof StarlinkDatasetSchema>;

// ---------------------------------------------------------------------------
// Runtime Extraction & Estimation Types
// ---------------------------------------------------------------------------

export interface FlightLegInput {
  marketingCarrier?: string;
  operatingCarrier?: string;
  /** Raw operator / airline label from Google Flights (e.g. "SkyWest DBA United Express"). */
  carrierName?: string;
  /** Full flight number if available (e.g. "UA 1234" or "UA1234"). */
  flightNumber?: string;
  /** Raw aircraft model string from Google Flights (e.g. "Boeing 737 MAX 9"). */
  aircraftRaw?: string;
  origin?: string;
  destination?: string;
  /** Departure ISO date or datetime string (YYYY-MM-DD or full ISO). */
  departureDate?: string;
  /** Departure display time (e.g. "8:15 AM"). */
  departureTime?: string;
  /** Arrival display time (e.g. "11:40 AM"). */
  arrivalTime?: string;
  /** Leg duration in minutes (used for duration-weighted multi-leg probability). */
  durationMinutes?: number;
}

export interface FlightItineraryInput {
  id: string;
  source: 'payload' | 'ssr' | 'dom';
  legs: FlightLegInput[];
  totalDurationMinutes?: number;
  stops: number;
  departureTime?: string;
  arrivalTime?: string;
  origin?: string;
  destination?: string;
  priceText?: string;
}

export type EstimateBasis =
  | 'live_tail_verified'
  | 'exact_variant'
  | 'aircraft_subfamily'
  | 'aircraft_family'
  | 'fleet_average'
  | 'coming_soon'
  | 'no_starlink'
  | 'unknown';

export type EstimateTier =
  | 'confirmed'     // Live tail verified or 100% equipped subfleet
  | 'high'          // 70% - 99%
  | 'moderate'      // 30% - 69%
  | 'low'           // 1% - 29%
  | 'coming_soon'   // 0% currently, announced rollout
  | 'none'          // 0% and not planned / competitor Wi-Fi
  | 'unknown';      // Airline not in dataset

export interface LegEstimate {
  leg: FlightLegInput;
  resolvedIata?: string;
  resolvedCarrierName: string;
  isCodeshare: boolean;
  /** 0..1 probability, or null if unknown. */
  probability: number | null;
  tier: EstimateTier;
  basis: EstimateBasis;
  basisLabel: string;
  matchedAircraftLabel?: string;
  equippedCount?: number;
  totalCount?: number;
  wifiPricing?: WifiPricing;
  loyaltyProgram?: string;
  launchWindow?: string;
  alternativeWifi?: string;
  notes?: string;
  dataUpdatedAt?: string;
  /** Non-null when departure is <=72h away and carrier has a live tracker link. */
  liveCheckUrl?: string;
  liveCheckLabel?: string;
  isNearTerm: boolean;
}

export interface ItineraryEstimate {
  /** Flight-duration weighted probability across all legs (0..1), or null if all unknown. */
  weightedProbability: number | null;
  tier: EstimateTier;
  /** True when multi-leg itinerary has legs differing by >=25 percentage points. */
  isMixedLegs: boolean;
  /** Short badge text for collapsed Google Flights row. */
  badgeText: string;
  /** Secondary short label (e.g. "of flight" for mixed multi-leg trips). */
  badgeSubtext?: string;
  legs: LegEstimate[];
  dataAsOf: string;
}

export type FilterMode = 'all' | 'guaranteed' | 'likely' | 'any';

export interface ExtensionSettings {
  filterMode: FilterMode;
  hideZeroPercentBadges: boolean;
}

export const DEFAULT_EXTENSION_SETTINGS: ExtensionSettings = {
  filterMode: 'all',
  hideZeroPercentBadges: false,
};
