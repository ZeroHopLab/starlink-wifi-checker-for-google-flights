import {
  StarlinkDatasetSchema,
  type AircraftFleetStats,
  type StarlinkDataset,
} from '../../shared/schema.js';

export interface MergeValidationResult {
  dataset: StarlinkDataset;
  warnings: string[];
}

export interface LiveAirlinePatch {
  iata: string;
  dataAsOf: string;
  fleet: AircraftFleetStats[];
  fleetTotals: { equipped: number; total: number };
}

/**
 * Merges live scraped patches onto the curated baseline dataset, validates
 * against Zod schema, and enforces drop-guardrails against sudden >20% regressions
 * in equipped counts caused by broken upstream HTML.
 */
export function mergeAndValidateDataset(
  baselineInput: unknown,
  livePatches: LiveAirlinePatch[],
  previousPublishedInput?: unknown,
  nowIso = new Date().toISOString(),
): MergeValidationResult {
  const warnings: string[] = [];
  const baseline = StarlinkDatasetSchema.parse(baselineInput);
  const previous = previousPublishedInput
    ? StarlinkDatasetSchema.safeParse(previousPublishedInput)
    : null;

  const mergedAirlines = structuredClone(baseline.airlines);
  let latestDataAsOf = baseline.dataAsOf;

  for (const patch of livePatches) {
    const existing = mergedAirlines[patch.iata];
    if (!existing) {
      warnings.push(`Ignoring live patch for unknown carrier ${patch.iata}`);
      continue;
    }

    // Preserve any curated entries not covered by the live source (e.g. UA ERJ-145 excluded from FleetRadar)
    const patchKeys = new Set(
      patch.fleet.map((f) => `${f.baseFamily}|${f.subfamily ?? ''}|${f.variant ?? ''}`),
    );
    const preserved = existing.fleet.filter(
      (f) => !patchKeys.has(`${f.baseFamily}|${f.subfamily ?? ''}|${f.variant ?? ''}`),
    );

    const candidateFleet = [...patch.fleet, ...preserved];
    const candidateTotals = {
      equipped: patch.fleetTotals.equipped,
      total: patch.fleetTotals.total,
    };

    // Regression guardrail: reject sudden >20% equipped drop vs baseline or previous published snapshot.
    const prevRecord = previous?.success ? previous.data.airlines[patch.iata] : existing;
    const prevEquipped = prevRecord?.fleetTotals?.equipped ?? existing.fleetTotals?.equipped ?? 0;

    if (prevEquipped >= 10 && candidateTotals.equipped < prevEquipped * 0.8) {
      warnings.push(
        `Guardrail rejected live patch for ${patch.iata}: equipped dropped from ${prevEquipped} to ${candidateTotals.equipped} (>20% drop). Keeping baseline.`,
      );
      continue;
    }

    mergedAirlines[patch.iata] = {
      ...existing,
      fleet: candidateFleet,
      fleetTotals: candidateTotals,
      updatedAt: patch.dataAsOf,
    };

    if (patch.dataAsOf > latestDataAsOf) {
      latestDataAsOf = patch.dataAsOf;
    }
  }

  const candidate: StarlinkDataset = {
    schemaVersion: 1,
    generatedAt: nowIso,
    dataAsOf: latestDataAsOf,
    airlines: mergedAirlines,
  };

  // Final strict Zod validation
  const validated = StarlinkDatasetSchema.parse(candidate);

  // Sanity check minimum carrier count
  if (Object.keys(validated.airlines).length < 20) {
    throw new Error('Dataset sanity check failed: fewer than 20 airlines present.');
  }

  return { dataset: validated, warnings };
}
