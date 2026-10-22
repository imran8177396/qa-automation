import { classifyExecutionFailure } from '../failures/execution-category';

export const MAX_INFRA_RETRIES = 1;

export interface AttemptSnapshot {
  attemptNumber: number;
  status: string;
  errorMessage: string | null;
  retryable: boolean;
  category: string;
  timeoutOperation: string | null;
}

export interface AttemptLedger {
  finalStatus: 'PASSED' | 'FAILED' | 'RECOVERED' | 'SKIPPED';
  attempts: AttemptSnapshot[];
  /** A later passing attempt does not erase an earlier failure. */
  originalFailurePreserved: boolean;
  note: string;
}

function statusOf(status: string | undefined): string {
  return String(status ?? '').trim().toLowerCase();
}

function failedStatus(status: string): boolean {
  return status === 'failed' || status === 'timedout' || status === 'interrupted' || status === 'unexpected';
}

function passedStatus(status: string): boolean {
  return status === 'passed' || status === 'expected';
}

export function summarizeAttempts(
  results: Array<{ status?: string; errorMessage?: string | null; errors?: Array<{ message?: string }> }>
): AttemptLedger {
  const attempts: AttemptSnapshot[] = results.map((result, index) => {
    const errorMessage = result.errorMessage ?? result.errors?.map((row) => row.message ?? '').join('\n') ?? null;
    const category = classifyExecutionFailure({
      errorMessage: errorMessage ?? '',
      stackTrace: '',
      durationMs: null,
    });
    const status = statusOf(result.status);
    return {
      attemptNumber: index,
      status: result.status ?? 'unknown',
      errorMessage,
      retryable: failedStatus(status) && category.retryable,
      category: category.category,
      timeoutOperation: category.timeoutOperation,
    };
  });

  if (attempts.length > 0 && attempts.every((row) => statusOf(row.status) === 'skipped')) {
    return {
      finalStatus: 'SKIPPED',
      attempts,
      originalFailurePreserved: false,
      note: 'Skipped attempts are not passes and are not product failures.',
    };
  }

  const failures = attempts.filter((row) => failedStatus(statusOf(row.status)));
  const last = attempts[attempts.length - 1];
  const lastPassed = last ? passedStatus(statusOf(last.status)) : false;
  const nonRetryableFailure = failures.some((row) => !row.retryable);

  if (failures.length === 0 && lastPassed) {
    return {
      finalStatus: 'PASSED',
      attempts,
      originalFailurePreserved: false,
      note: 'Every attempt passed.',
    };
  }

  if (nonRetryableFailure) {
    return {
      finalStatus: 'FAILED',
      attempts,
      originalFailurePreserved: true,
      note: lastPassed
        ? 'A later attempt passed. The original non-retryable failure stays FAILED and is not a pass.'
        : 'A non-retryable failure is preserved. Retries do not change it into a pass.',
    };
  }

  if (failures.length > 0 && lastPassed) {
    return {
      finalStatus: 'RECOVERED',
      attempts,
      originalFailurePreserved: true,
      note: 'Infrastructure attempts failed and a later attempt passed. Recovery is separate from PASSED.',
    };
  }

  return {
    finalStatus: 'FAILED',
    attempts,
    originalFailurePreserved: failures.length > 0,
    note: failures.length > 0 ? 'The last attempt failed.' : 'No passing attempt was recorded.',
  };
}
