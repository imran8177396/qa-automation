import { readJsonIfExists } from '../discovery/write-json';
import { PATHS } from '../lib/paths';
import type { ExplorationBuckets, ExplorationCatalog, ExplorationResults } from './types';

const EMPTY_BUCKETS: ExplorationBuckets = {
  generated: 0,
  executed: 0,
  approved: 0,
  blocked: 0,
  requiresReview: 0,
  passed: 0,
  failed: 0,
};

/**
 * Generated = planned and not executed. Executed = passed or failed evidence runs.
 * Approved = human status only. None of these increment official item coverage.
 */
export function summarizeExploration(
  catalog: ExplorationCatalog | null,
  results: ExplorationResults | null
): ExplorationBuckets {
  if (!catalog) return { ...EMPTY_BUCKETS };
  const executedIds = new Set(
    (results?.rows ?? [])
      .filter((row) => row.status === 'passed' || row.status === 'failed')
      .map((row) => row.id)
  );
  const approved = catalog.scenarios.filter((row) => row.status === 'approved').length;
  return {
    generated: catalog.scenarios.filter((row) => row.status === 'generated' && !executedIds.has(row.id)).length,
    executed: executedIds.size,
    approved,
    blocked: catalog.scenarios.filter((row) => row.status === 'blocked').length,
    requiresReview: catalog.scenarios.filter((row) => row.status === 'requires-review').length,
    passed: (results?.rows ?? []).filter((row) => row.status === 'passed').length,
    failed: (results?.rows ?? []).filter((row) => row.status === 'failed').length,
  };
}

export function readExplorationBuckets(): ExplorationBuckets {
  return summarizeExploration(
    readJsonIfExists<ExplorationCatalog>(PATHS.exploratoryScenariosFile),
    readJsonIfExists<ExplorationResults>(PATHS.exploratoryResultsFile)
  );
}

/**
 * Official coverage must not treat generated-but-unexecuted scenarios as tested items.
 * Passed exploratory rows are reported here and are not added to testableItems.
 */
export function explorationCoverageNote(): string {
  const catalog = readJsonIfExists<ExplorationCatalog>(PATHS.exploratoryScenariosFile);
  if (!catalog) {
    return 'Exploratory scenarios were not generated for this run. Generated 0. Executed 0. Approved 0. Official item coverage is unchanged.';
  }
  const buckets = readExplorationBuckets();
  return (
    `Exploratory scenarios are not official coverage. ` +
    `Generated (not executed): ${buckets.generated}. ` +
    `Executed: ${buckets.executed} (passed ${buckets.passed}, failed ${buckets.failed}). ` +
    `Approved: ${buckets.approved}. ` +
    `Blocked: ${buckets.blocked}. Requires review: ${buckets.requiresReview}. ` +
    'Unknown expectations stay requires-review and are not failed defects. Promotion proposals stay review-only.'
  );
}
