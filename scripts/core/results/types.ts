/**
 * Canonical result model (Phase 1).
 *
 * Persistence is the existing JSON file store (reports/orchestrator +
 * reports/history). There is no SQL database in this repo; uniqueness is
 * enforced in code the same way appendRunRecord rejects duplicate runIds.
 *
 * Historical engine statuses (PASS / FAIL / …) are never overwritten.
 * Canonical statuses are derived through the explicit mapping layer.
 */

export const CANONICAL_RESULT_SCHEMA = 'canonical-results/v1' as const;

export const CANONICAL_OUTCOME_STATUSES = [
  'PASSED',
  'FAILED_PRODUCT',
  'ERROR_AUTOMATION',
  'ERROR_ENVIRONMENT',
  'BLOCKED',
  'SKIPPED',
  'NOT_APPLICABLE',
  'NOT_EXECUTED',
  'NEEDS_REVIEW',
] as const;

export type CanonicalOutcomeStatus = (typeof CANONICAL_OUTCOME_STATUSES)[number];

/** Historical statuses this mapping layer accepts. Unknown strings stay NEEDS_REVIEW. */
export const HISTORICAL_SOURCE_STATUSES = [
  'PASS',
  'PASSED',
  'FAIL',
  'FAILED',
  'SKIPPED',
  'BLOCKED',
  'NOT_TESTED',
  'REQUIRES_CONFIGURATION',
  'NOT_APPLICABLE',
  'TIMEOUT',
  'TIMEDOUT',
  'CANCELLED',
  'FLAKY',
  'UNKNOWN',
  'RECORDED',
  'UNEXPECTED',
  'INTERRUPTED',
  'NOT_EXECUTED',
] as const;

export type HistoricalSourceStatus = (typeof HISTORICAL_SOURCE_STATUSES)[number];

export const CANONICAL_FAILURE_CATEGORIES = [
  'PRODUCT',
  'AUTOMATION',
  'ENVIRONMENT',
  'CONFIGURATION',
  'TEST_DATA',
  'UNCLASSIFIED',
] as const;

export type CanonicalFailureCategory = (typeof CANONICAL_FAILURE_CATEGORIES)[number];

export const CANONICAL_SEVERITIES = ['critical', 'high', 'medium', 'low', 'info', 'unclassified'] as const;
export type CanonicalSeverity = (typeof CANONICAL_SEVERITIES)[number];

export interface CanonicalEvidenceRef {
  kind: string;
  path: string;
  available: boolean;
}

export interface CanonicalRetryRecord {
  attemptId: string;
  attemptNumber: number;
  sourceStatus: string;
  canonicalStatus: CanonicalOutcomeStatus;
}

export interface CanonicalAttempt {
  schema: typeof CANONICAL_RESULT_SCHEMA;
  projectId: string;
  environmentId: string;
  runId: string;
  testCaseId: string;
  attemptId: string;
  attemptNumber: number;
  module: string;
  testCategory: string;
  /** Producing spec / engine title. Used to join failure analysis; not a status. */
  sourceTitle: string | null;
  targetUrl: string;
  browser: string | null;
  viewport: string | null;
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number | null;
  /** Original status from the producing engine. Never rewritten. */
  sourceStatus: string;
  canonicalStatus: CanonicalOutcomeStatus;
  mappingReason: string;
  failureCategory: CanonicalFailureCategory | null;
  severity: CanonicalSeverity;
  errorMessage: string | null;
  stackTrace: string | null;
  evidence: CanonicalEvidenceRef[];
  assertionRan: boolean;
  evidencePresent: boolean;
  isRetest: boolean;
  isRetry: boolean;
}

export interface CanonicalTestCaseOutcome {
  projectId: string;
  environmentId: string;
  runId: string;
  testCaseId: string;
  module: string;
  testCategory: string;
  targetUrl: string;
  /** Final outcome from attempts. Not a recount of a single retry. */
  finalStatus: CanonicalOutcomeStatus;
  finalizeReason: string;
  attemptIds: string[];
  retryHistory: CanonicalRetryRecord[];
  retestAttemptIds: string[];
}

export interface CanonicalResultStore {
  schema: typeof CANONICAL_RESULT_SCHEMA;
  generatedAt: string;
  projectId: string;
  environmentId: string;
  runId: string;
  targetUrl: string;
  attempts: CanonicalAttempt[];
  outcomes: CanonicalTestCaseOutcome[];
}

export interface CanonicalStatusCounts {
  PASSED: number;
  FAILED_PRODUCT: number;
  ERROR_AUTOMATION: number;
  ERROR_ENVIRONMENT: number;
  BLOCKED: number;
  SKIPPED: number;
  NOT_APPLICABLE: number;
  NOT_EXECUTED: number;
  NEEDS_REVIEW: number;
}

/** Which run a suite's results file came from, inferred from its own timestamp. */
export interface CanonicalSourceRun {
  suite: string;
  /** Posix-relative path under the repo root. */
  path: string;
  /** Playwright stats.startTime or engine summary generatedAt. Null when the file records none. */
  startedAt: string | null;
  /** The current run ID, `standalone run started <time>`, or `unknown run`. */
  runId: string;
  inCurrentRun: boolean;
}

export interface CanonicalRunSummary {
  schema: typeof CANONICAL_RESULT_SCHEMA;
  generatedAt: string;
  projectId: string;
  environmentId: string;
  runId: string;
  targetUrl: string;
  attemptCount: number;
  testCaseCount: number;
  byStatus: CanonicalStatusCounts;
  /** Outcomes that represent a completed execution (not skip / n/a / not executed). */
  executedCount: number;
  /** PASSED only. */
  passedCount: number;
  /** FAILED_PRODUCT only — never includes infrastructure or NEEDS_REVIEW. */
  failedProductCount: number;
  errorAutomationCount: number;
  errorEnvironmentCount: number;
  blockedCount: number;
  skippedCount: number;
  notApplicableCount: number;
  notExecutedCount: number;
  needsReviewCount: number;
  /**
   * PASSED ÷ (PASSED + FAILED_PRODUCT). Skipped, blocked, infra errors,
   * and NEEDS_REVIEW are excluded. Null when the denominator is 0.
   */
  productPassRatePercent: number | null;
  productPassRateNumerator: number;
  productPassRateDenominator: number;
  notes: string[];
  /**
   * Labels from the metrics service. Counts above are aligned to these
   * categories when the summary is written from the canonical store.
   */
  metrics?: {
    productPassRate: { display: string; percent: number | null; numerator: number; denominator: number };
    productExecutionCoverage: { display: string; percent: number | null; numerator: number; denominator: number };
    environmentFailureRate: { display: string };
    flakyTestRate: { display: string };
    requirementCoverage: { display: string };
  };
  /** One entry per suite file the rebuild read. Absent on summaries written before this field existed. */
  sources?: CanonicalSourceRun[];
}

export interface MappingContext {
  sourceStatus: string;
  assertionRan: boolean;
  evidencePresent: boolean;
  ownerClassification?: string | null;
  failureClass?: string | null;
}

export interface AttemptDraft {
  projectId?: string;
  environmentId?: string;
  runId?: string;
  testCaseId: string;
  attemptNumber?: number;
  module: string;
  testCategory: string;
  sourceTitle?: string | null;
  targetUrl?: string;
  browser?: string | null;
  viewport?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  durationMs?: number | null;
  sourceStatus: string;
  failureCategory?: CanonicalFailureCategory | null;
  severity?: CanonicalSeverity;
  errorMessage?: string | null;
  stackTrace?: string | null;
  evidence?: CanonicalEvidenceRef[];
  assertionRan?: boolean;
  ownerClassification?: string | null;
  failureClass?: string | null;
  isRetest?: boolean;
}
