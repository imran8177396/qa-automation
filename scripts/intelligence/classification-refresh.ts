import { observedFeatureNames, type SiteClassification, type SiteType } from './site-classification-types';

export interface ClassificationRefresh {
  compared: boolean;
  updated: boolean;
  previousPrimaryType: SiteType | null;
  currentPrimaryType: SiteType;
  newObservedFeatures: string[];
  removedObservedFeatures: string[];
  reason: string;
}

/**
 * Compare a public-only (or stale) classification with the merged-discovery result.
 * A change means the execution plan must be regenerated before execute stages run.
 */
export function diffClassifications(
  previous: SiteClassification | null,
  current: SiteClassification
): ClassificationRefresh {
  if (!previous) {
    return {
      compared: false,
      updated: false,
      previousPrimaryType: null,
      currentPrimaryType: current.primaryType,
      newObservedFeatures: [],
      removedObservedFeatures: [],
      reason: 'No prior public classification. The final plan uses the current (merged) discovery artifacts.',
    };
  }

  const before = new Set(observedFeatureNames(previous));
  const after = new Set(observedFeatureNames(current));
  const newObservedFeatures = [...after].filter((feature) => !before.has(feature)).sort();
  const removedObservedFeatures = [...before].filter((feature) => !after.has(feature)).sort();
  const typeChanged = previous.primaryType !== current.primaryType;
  const updated = typeChanged || newObservedFeatures.length > 0;

  return {
    compared: true,
    updated,
    previousPrimaryType: previous.primaryType,
    currentPrimaryType: current.primaryType,
    newObservedFeatures,
    removedObservedFeatures,
    reason: updated
      ? `Discovery after the public pass changed classification (${previous.primaryType} → ${current.primaryType}` +
        `${newObservedFeatures.length > 0 ? `; new OBSERVED: ${newObservedFeatures.join(', ')}` : ''}). The execution plan was regenerated so later stages do not use a stale plan.`
      : 'Later discovery artifacts did not add OBSERVED capabilities. The existing classification stands.',
  };
}
