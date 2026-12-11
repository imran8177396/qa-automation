import type { CanonicalAttempt, CanonicalOutcomeStatus, CanonicalRetryRecord, CanonicalTestCaseOutcome } from './types';

const PRODUCT_OR_ERROR: ReadonlySet<CanonicalOutcomeStatus> = new Set([
  'FAILED_PRODUCT',
  'ERROR_AUTOMATION',
  'ERROR_ENVIRONMENT',
]);

/**
 * Final test-case outcome from attempts. Retries stay on retryHistory.
 * A later PASS after an earlier product/infra fail is NEEDS_REVIEW (flaky),
 * not PASSED. Historical source statuses on attempts are unchanged.
 */
export function finalizeTestCase(attempts: CanonicalAttempt[]): CanonicalTestCaseOutcome {
  if (attempts.length === 0) {
    throw new Error('finalizeTestCase requires at least one attempt.');
  }
  const ordered = [...attempts].sort((left, right) => left.attemptNumber - right.attemptNumber);
  const first = ordered[0];
  const last = ordered[ordered.length - 1];
  const retryHistory: CanonicalRetryRecord[] = ordered.map((row) => ({
    attemptId: row.attemptId,
    attemptNumber: row.attemptNumber,
    sourceStatus: row.sourceStatus,
    canonicalStatus: row.canonicalStatus,
  }));

  const statuses = new Set(ordered.map((row) => row.canonicalStatus));
  const hadFailLike = ordered.some((row) => PRODUCT_OR_ERROR.has(row.canonicalStatus));
  const hadPass = ordered.some((row) => row.canonicalStatus === 'PASSED');

  let finalStatus: CanonicalOutcomeStatus = last.canonicalStatus;
  let finalizeReason = `Final status taken from last attempt ${last.attemptId} (${last.canonicalStatus}).`;

  if (hadPass && hadFailLike) {
    finalStatus = 'NEEDS_REVIEW';
    finalizeReason =
      'Attempts include both PASSED and a product/infrastructure failure. Final outcome is NEEDS_REVIEW, not PASSED.';
  } else if (statuses.size === 1) {
    finalizeReason = `All ${ordered.length} attempt(s) are ${last.canonicalStatus}.`;
  }

  return {
    projectId: first.projectId,
    environmentId: first.environmentId,
    runId: first.runId,
    testCaseId: first.testCaseId,
    module: first.module,
    testCategory: first.testCategory,
    targetUrl: first.targetUrl,
    finalStatus,
    finalizeReason,
    attemptIds: ordered.map((row) => row.attemptId),
    retryHistory,
    retestAttemptIds: ordered.filter((row) => row.isRetest).map((row) => row.attemptId),
  };
}

export function finalizeAllTestCases(attempts: CanonicalAttempt[]): CanonicalTestCaseOutcome[] {
  const grouped = new Map<string, CanonicalAttempt[]>();
  for (const attempt of attempts) {
    const key = `${attempt.runId}::${attempt.testCaseId}`;
    const list = grouped.get(key) ?? [];
    list.push(attempt);
    grouped.set(key, list);
  }
  return [...grouped.values()].map((group) => finalizeTestCase(group));
}
