import type { ClassifiedFailure } from '../../failures/types';
import type { CanonicalAttempt } from './types';
import { buildCanonicalAttempt } from './identity';

function norm(value: string | null | undefined): string {
  return String(value ?? '').trim().toLowerCase();
}

/** Among rows matching title or error plus browser, the row from the attempt's own suite wins. */
function findClassification(attempt: CanonicalAttempt, failures: ClassifiedFailure[]): ClassifiedFailure | undefined {
  const title = norm(attempt.sourceTitle);
  const browser = norm(attempt.browser);
  const error = norm(attempt.errorMessage);
  const module = norm(attempt.module);
  const matches = failures.filter((row) => {
    const sameTitle = title.length > 0 && norm(row.title) === title;
    const sameBrowser = !browser || !row.evidence?.projectName || norm(row.evidence.projectName) === browser;
    const sameError = error.length > 0 && norm(row.evidence?.errorMessage) === error;
    return (sameTitle && sameBrowser) || (sameError && sameBrowser);
  });
  return (module ? matches.find((row) => norm(row.source) === module) : undefined) ?? matches[0];
}

/**
 * Re-map FAIL attempts after failure analysis. Source status is preserved.
 * Unmatched FAIL attempts keep their existing canonical status.
 */
export function applyFailureClassifications(
  attempts: CanonicalAttempt[],
  failures: ClassifiedFailure[]
): CanonicalAttempt[] {
  if (failures.length === 0) return attempts;
  return attempts.map((attempt) => {
    if (!/^(FAIL|FAILED|UNEXPECTED)$/i.test(attempt.sourceStatus)) return attempt;
    const classified = findClassification(attempt, failures);
    if (!classified) return attempt;
    return buildCanonicalAttempt(
      {
        projectId: attempt.projectId,
        environmentId: attempt.environmentId,
        runId: attempt.runId,
        testCaseId: attempt.testCaseId,
        attemptNumber: attempt.attemptNumber,
        module: attempt.module,
        testCategory: attempt.testCategory,
        sourceTitle: attempt.sourceTitle,
        targetUrl: attempt.targetUrl,
        browser: attempt.browser,
        viewport: attempt.viewport,
        startedAt: attempt.startedAt,
        endedAt: attempt.endedAt,
        durationMs: attempt.durationMs,
        sourceStatus: attempt.sourceStatus,
        severity: attempt.severity,
        errorMessage: attempt.errorMessage,
        stackTrace: attempt.stackTrace,
        evidence: attempt.evidence,
        assertionRan: attempt.assertionRan,
        ownerClassification: classified.ownerClassification,
        failureClass: classified.classification,
        isRetest: attempt.isRetest,
      },
      {
        projectId: attempt.projectId,
        environmentId: attempt.environmentId,
        runId: attempt.runId,
        targetUrl: attempt.targetUrl,
      }
    );
  });
}
