import type { CanonicalAttempt } from './types';

export class CanonicalConstraintError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'CanonicalConstraintError';
    this.code = code;
  }
}

export function assertValidAttempt(attempt: CanonicalAttempt): void {
  if (!attempt.runId.trim()) {
    throw new CanonicalConstraintError('runId', 'Canonical attempt requires runId.');
  }
  if (!attempt.projectId.trim()) {
    throw new CanonicalConstraintError('projectId', 'Canonical attempt requires projectId.');
  }
  if (!attempt.testCaseId.trim()) {
    throw new CanonicalConstraintError('testCaseId', 'Canonical attempt requires testCaseId.');
  }
  if (!attempt.attemptId.trim()) {
    throw new CanonicalConstraintError('attemptId', 'Canonical attempt requires attemptId.');
  }
  if (!Number.isInteger(attempt.attemptNumber) || attempt.attemptNumber < 0) {
    throw new CanonicalConstraintError('attemptNumber', 'Canonical attemptNumber must be a non-negative integer.');
  }
}

/**
 * Unique (runId, testCaseId, attemptNumber) / unique attemptId.
 * Duplicate inserts throw — they are not merged and not silently dropped.
 */
export function insertAttempt(store: Map<string, CanonicalAttempt>, attempt: CanonicalAttempt): void {
  assertValidAttempt(attempt);
  if (store.has(attempt.attemptId)) {
    throw new CanonicalConstraintError(
      'duplicate-attempt',
      `Duplicate canonical attemptId ${JSON.stringify(attempt.attemptId)}.`
    );
  }
  const composite = `${attempt.runId}::${attempt.testCaseId}::${attempt.attemptNumber}`;
  for (const existing of store.values()) {
    if (`${existing.runId}::${existing.testCaseId}::${existing.attemptNumber}` === composite) {
      throw new CanonicalConstraintError(
        'duplicate-attempt-number',
        `Duplicate attemptNumber ${attempt.attemptNumber} for testCaseId ${JSON.stringify(attempt.testCaseId)} in run ${JSON.stringify(attempt.runId)}.`
      );
    }
  }
  store.set(attempt.attemptId, attempt);
}

export function attemptsFromStore(store: Map<string, CanonicalAttempt>): CanonicalAttempt[] {
  return [...store.values()].sort((left, right) => {
    const byCase = left.testCaseId.localeCompare(right.testCaseId);
    if (byCase !== 0) return byCase;
    return left.attemptNumber - right.attemptNumber;
  });
}
