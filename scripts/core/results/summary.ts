import { productPassRate } from '../../lib/pass-rate';
import { CANONICAL_OUTCOME_STATUSES, CANONICAL_RESULT_SCHEMA, type CanonicalOutcomeStatus, type CanonicalRunSummary, type CanonicalStatusCounts, type CanonicalTestCaseOutcome } from './types';

const EXECUTED_STATUSES: ReadonlySet<CanonicalOutcomeStatus> = new Set([
  'PASSED',
  'FAILED_PRODUCT',
  'ERROR_AUTOMATION',
  'ERROR_ENVIRONMENT',
  'NEEDS_REVIEW',
]);

export function emptyCanonicalStatusCounts(): CanonicalStatusCounts {
  return {
    PASSED: 0,
    FAILED_PRODUCT: 0,
    ERROR_AUTOMATION: 0,
    ERROR_ENVIRONMENT: 0,
    BLOCKED: 0,
    SKIPPED: 0,
    NOT_APPLICABLE: 0,
    NOT_EXECUTED: 0,
    NEEDS_REVIEW: 0,
  };
}

export function countFinalStatuses(outcomes: CanonicalTestCaseOutcome[]): CanonicalStatusCounts {
  const counts = emptyCanonicalStatusCounts();
  for (const row of outcomes) {
    counts[row.finalStatus] += 1;
  }
  return counts;
}

/**
 * Official run totals. Counts final test-case outcomes, not retry attempts.
 * Product pass rate excludes infra errors, blocked, skipped, and NEEDS_REVIEW.
 */
export function summarizeCanonicalOutcomes(input: {
  generatedAt?: string;
  projectId: string;
  environmentId: string;
  runId: string;
  targetUrl: string;
  attemptCount: number;
  outcomes: CanonicalTestCaseOutcome[];
  notes?: string[];
}): CanonicalRunSummary {
  const byStatus = countFinalStatuses(input.outcomes);
  const passedCount = byStatus.PASSED;
  const failedProductCount = byStatus.FAILED_PRODUCT;
  const rate = productPassRate({ passed: passedCount, failedProduct: failedProductCount });
  let executedCount = 0;
  for (const status of CANONICAL_OUTCOME_STATUSES) {
    if (EXECUTED_STATUSES.has(status)) executedCount += byStatus[status];
  }
  return {
    schema: CANONICAL_RESULT_SCHEMA,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    projectId: input.projectId,
    environmentId: input.environmentId,
    runId: input.runId,
    targetUrl: input.targetUrl,
    attemptCount: input.attemptCount,
    testCaseCount: input.outcomes.length,
    byStatus,
    executedCount,
    passedCount,
    failedProductCount,
    errorAutomationCount: byStatus.ERROR_AUTOMATION,
    errorEnvironmentCount: byStatus.ERROR_ENVIRONMENT,
    blockedCount: byStatus.BLOCKED,
    skippedCount: byStatus.SKIPPED,
    notApplicableCount: byStatus.NOT_APPLICABLE,
    notExecutedCount: byStatus.NOT_EXECUTED,
    needsReviewCount: byStatus.NEEDS_REVIEW,
    productPassRatePercent: rate.value,
    productPassRateNumerator: rate.numerator,
    productPassRateDenominator: rate.denominator,
    notes: input.notes ?? [
      'Totals are final test-case outcomes from the canonical result model.',
      'Product pass rate = PASSED ÷ (PASSED + FAILED_PRODUCT).',
      'ERROR_AUTOMATION, ERROR_ENVIRONMENT, BLOCKED, SKIPPED, NOT_APPLICABLE, NOT_EXECUTED, and NEEDS_REVIEW are not FAILED_PRODUCT.',
    ],
  };
}
