import type { FilterMode, ItineraryEstimate } from '../../../shared/schema.js';

export function matchesFilterMode(estimate: ItineraryEstimate, mode: FilterMode): boolean {
  if (mode === 'all') return true;
  if (estimate.weightedProbability === null) return false;

  switch (mode) {
    case 'guaranteed':
      return estimate.tier === 'confirmed' || estimate.weightedProbability >= 0.995;
    case 'likely':
      return estimate.weightedProbability >= 0.5;
    case 'any':
      return estimate.weightedProbability > 0;
  }
}

export function shouldHideBadge(
  estimate: ItineraryEstimate,
  hideZeroPercentBadges: boolean,
): boolean {
  if (!hideZeroPercentBadges) return false;
  return estimate.tier === 'none' || estimate.tier === 'coming_soon' || estimate.weightedProbability === 0;
}
