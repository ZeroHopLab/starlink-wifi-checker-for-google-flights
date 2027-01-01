import {
  StarlinkDatasetSchema,
  type AircraftFleetStats,
  type AirlineStarlinkRecord,
  type StarlinkDataset,
} from '../../shared/schema.js';

export interface MergeValidationResult {
  dataset: StarlinkDataset;
  warnings: string[];
}

export interface LiveAirlinePatch {
  iata: string;
  dataAsOf: string;
  /**
   * - `authoritative` (default): Official airline tracker with both equipped & total counts.
   * - `monotonic`: Multi-airline tail/sighting tracker; preserves curated totals and only
   *   applies forward progress (`newEquipped > existingEquipped`), promoting `coming_soon`
   *   carriers to `active` once equipped aircraft appear.
   */
  mode?: 'authoritative' | 'monotonic';
  fleet: AircraftFleetStats[];
  fleetTotals: { equipped: number; total: number };
  /** True when the scraped total is an approximate rounded figure like "300+" rather than a roster count. */
  fleetTotalIsApproximate?: boolean;
  sourceUrl?: string;
}

function appendUniqueSource(sources: string[], sourceUrl?: string): string[] {
  if (!sourceUrl || sources.includes(sourceUrl)) return sources;
  return [...sources, sourceUrl];
}

function applyMonotonicPatch(
  existing: AirlineStarlinkRecord,
  patch: LiveAirlinePatch,
): { updated: AirlineStarlinkRecord; changed: boolean } {
  const nextFleet = structuredClone(existing.fleet);
  const aggregatedByRowIdx = new Map<number, number>();

  // Map each scraped aircraft count to the most specific compatible curated fleet row
  // (variant -> subfamily -> family-level -> single compatible subfamily/family row).
  // Never invent fake `total = equipped` (100%) rows for aircraft types absent from curated totals.
  for (const item of patch.fleet) {
    if (item.equipped <= 0) continue;

    let matchIdx = -1;
    if (item.variant) {
      matchIdx = nextFleet.findIndex((f) => f.variant === item.variant);
    }
    if (matchIdx === -1 && item.subfamily) {
      matchIdx = nextFleet.findIndex((f) => !f.variant && f.subfamily === item.subfamily);
    }
    if (matchIdx === -1) {
      // Fall back to a family-level row without variant/subfamily
      matchIdx = nextFleet.findIndex(
        (f) => !f.variant && !f.subfamily && f.baseFamily === item.baseFamily,
      );
    }
    if (matchIdx === -1 && item.subfamily) {
      // If the airline has exactly one fleet row in the same subfamily (e.g. EI A321LR under A321-NEO)
      const subfamilyIndices = nextFleet
        .map((f, idx) => (f.subfamily === item.subfamily ? idx : -1))
        .filter((idx) => idx >= 0);
      if (subfamilyIndices.length === 1) {
        matchIdx = subfamilyIndices[0]!;
      }
    }
    if (matchIdx === -1) {
      // Single-row baseFamily fallback ONLY when no conflicting subfamily/variant exists
      const familyIndices = nextFleet
        .map((f, idx) =>
          f.baseFamily === item.baseFamily &&
          (!f.subfamily || !item.subfamily || f.subfamily === item.subfamily) &&
          (!f.variant || !item.variant || f.variant === item.variant)
            ? idx
            : -1,
        )
        .filter((idx) => idx >= 0);
      if (familyIndices.length === 1) {
        matchIdx = familyIndices[0]!;
      }
    }

    if (matchIdx >= 0) {
      aggregatedByRowIdx.set(matchIdx, (aggregatedByRowIdx.get(matchIdx) ?? 0) + item.equipped);
    }
  }

  let changed = false;

  for (const [idx, scrapedEquipped] of aggregatedByRowIdx.entries()) {
    const row = nextFleet[idx]!;
    if (scrapedEquipped > row.equipped) {
      const nextTotal = Math.max(row.total, scrapedEquipped);
      row.equipped = scrapedEquipped;
      row.total = nextTotal;
      row.status = scrapedEquipped >= nextTotal ? 'complete' : 'installing';
      row.updatedAt = patch.dataAsOf;
      changed = true;
    }
  }

  const prevEquipped = existing.fleetTotals?.equipped ?? 0;
  const prevTotal = existing.fleetTotals?.total ?? 0;

  // Keep airline-wide fleetTotals bounded by authoritative/tracker totals (never sum across mixed snapshots),
  // and never overwrite a curated real fleet total with an approximate rounded "N+" marketing total.
  const nextEquipped = Math.max(prevEquipped, patch.fleetTotals.equipped);
  const usePatchTotal = !patch.fleetTotalIsApproximate || prevTotal === 0;
  const nextTotal = Math.max(
    prevTotal,
    nextEquipped,
    usePatchTotal ? patch.fleetTotals.total : 0,
  );

  if (nextEquipped > prevEquipped || nextTotal > prevTotal) {
    changed = true;
  }

  const nextStatus =
    existing.status === 'coming_soon' && nextEquipped > 0 ? 'active' : existing.status;
  if (nextStatus !== existing.status) {
    changed = true;
  }

  if (!changed) {
    return { updated: existing, changed: false };
  }

  const updated: AirlineStarlinkRecord = {
    ...existing,
    status: nextStatus,
    launchWindow: nextStatus === 'active' ? undefined : existing.launchWindow,
    fleet: nextFleet,
    fleetTotals:
      nextTotal > 0
        ? {
            equipped: nextEquipped,
            total: nextTotal,
          }
        : existing.fleetTotals,
    sources: appendUniqueSource(existing.sources, patch.sourceUrl),
    updatedAt: patch.dataAsOf > existing.updatedAt ? patch.dataAsOf : existing.updatedAt,
  };

  return { updated, changed: true };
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

    const mode = patch.mode ?? 'authoritative';

    if (mode === 'monotonic') {
      const { updated, changed } = applyMonotonicPatch(existing, patch);
      if (changed) {
        mergedAirlines[patch.iata] = updated;
        if (patch.dataAsOf > latestDataAsOf) {
          latestDataAsOf = patch.dataAsOf;
        }
      }
      continue;
    }

    // Authoritative official tracker merge:
    // Preserve curated entries not covered by the live source (e.g. UA ERJ-145, HA B717),
    // while letting family-level patch rows (e.g. HA A330) supersede variant-level curated rows (HA A330-200).
    const patchKeys = new Set(
      patch.fleet.map((f) => `${f.baseFamily}|${f.subfamily ?? ''}|${f.variant ?? ''}`),
    );
    const patchFamilyCovers = new Set(
      patch.fleet.filter((f) => !f.subfamily && !f.variant).map((f) => f.baseFamily),
    );
    const preserved = existing.fleet.filter(
      (f) =>
        !patchKeys.has(`${f.baseFamily}|${f.subfamily ?? ''}|${f.variant ?? ''}`) &&
        !patchFamilyCovers.has(f.baseFamily),
    );

    const candidateFleet = [...patch.fleet, ...preserved];
    const preservedEquipped = preserved.reduce((s, f) => s + f.equipped, 0);
    const preservedTotal = preserved.reduce((s, f) => s + f.total, 0);
    const candidateTotals = {
      equipped: patch.fleetTotals.equipped + preservedEquipped,
      total: patch.fleetTotals.total + preservedTotal,
    };

    // Regression guardrail: reject sudden >20% equipped drop vs baseline or previous published snapshot.
    // Evaluate against the raw patch equipped count (plus any preserved non-zero rows only when the
    // patch itself covers at least 80% of baseline) so a broken 1-row scrape cannot hide behind preserved rows.
    const prevRecord = previous?.success ? previous.data.airlines[patch.iata] : existing;
    const prevEquipped = prevRecord?.fleetTotals?.equipped ?? existing.fleetTotals?.equipped ?? 0;

    if (prevEquipped >= 10 && patch.fleetTotals.equipped < prevEquipped * 0.8) {
      warnings.push(
        `Guardrail rejected live patch for ${patch.iata}: equipped dropped from ${prevEquipped} to ${patch.fleetTotals.equipped} (>20% drop). Keeping baseline.`,
      );
      continue;
    }

    mergedAirlines[patch.iata] = {
      ...existing,
      status: existing.status === 'coming_soon' && candidateTotals.equipped > 0 ? 'active' : existing.status,
      launchWindow:
        existing.status === 'coming_soon' && candidateTotals.equipped > 0
          ? undefined
          : existing.launchWindow,
      fleet: candidateFleet,
      fleetTotals: candidateTotals,
      sources: appendUniqueSource(existing.sources, patch.sourceUrl),
      updatedAt: patch.dataAsOf > existing.updatedAt ? patch.dataAsOf : existing.updatedAt,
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
