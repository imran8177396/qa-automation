import type { CanonicalOutcomeStatus, CanonicalStatusCounts } from '../core/results/types';

export const METRICS_SCHEMA = 'qa-metrics/v1' as const;

/**
 * One counted percentage. `percent` is null when the denominator is 0.
 * `display` always names the denominator and the exclusions.
 */
export interface CountedMetric {
  id: string;
  numerator: number;
  denominator: number;
  percent: number | null;
  exclusions: string[];
  display: string;
}

export interface MetricsTestCase {
  testCaseId: string;
  finalStatus: CanonicalOutcomeStatus;
  /** Attempts in this evaluation window. Length is the attempt count. */
  attemptStatuses: CanonicalOutcomeStatus[];
  /** True only when a product assertion ran on the deciding attempt. */
  assertionRan: boolean;
  /** True only when that attempt has evidence. Missing evidence is not a pass. */
  evidencePresent: boolean;
  /** Generated case that was not part of the applicable scope. */
  generatedUnexecuted?: boolean;
}

export interface MetricsRequirement {
  id: string;
  inScope: boolean;
  /** Non-empty evidence references. An empty list is not coverage. */
  evidenceRefs: string[];
}

export interface ReleasePolicy {
  version: string;
  requiredModules: string[];
  minProductPassRatePercent?: number | null;
  minProductExecutionCoveragePercent?: number | null;
  maxEnvironmentFailureRatePercent?: number | null;
  maxFlakyTestRatePercent?: number | null;
  maxUnresolvedCriticalDefects?: number | null;
  prohibitedStates: CanonicalOutcomeStatus[];
  requireEvidenceForProductOutcomes: boolean;
}

export type ReleaseDecisionStatus = 'PASS' | 'FAIL' | 'BLOCKED' | 'NOT_CONFIGURED';

export interface ReleaseDecision {
  policyVersion: string;
  status: ReleaseDecisionStatus;
  reasons: string[];
}

export interface RunMetrics {
  schema: typeof METRICS_SCHEMA;
  uniqueTestCases: number;
  attemptCount: number;
  generatedUnexecuted: number;
  /** Adjusted categories. Sum equals uniqueTestCases. */
  categories: CanonicalStatusCounts;
  productPassRate: CountedMetric;
  productExecutionCoverage: CountedMetric;
  requirementCoverage: CountedMetric;
  environmentFailureRate: CountedMetric;
  flakyTestRate: CountedMetric;
  invariants: { ok: boolean; failures: string[] };
  releaseDecision: ReleaseDecision | null;
}
