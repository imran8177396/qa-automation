/**
 * Execution categories for one failure. Historical mechanism classes
 * (ASSERTION_FAILURE, NAVIGATION_TIMEOUT, …) stay on `classification`.
 * This layer names the step that failed. A timeout is not a product defect.
 * A teardown appendix does not replace that step.
 */

import { DNS_FAILURE_TEXT } from './network-text';

export const EXECUTION_FAILURE_CATEGORIES = [
  'PRODUCT_BEHAVIOR',
  'ASSERTION_MISMATCH',
  'LOCATOR_OR_SCRIPT',
  'BROWSER_LIFECYCLE',
  'BROWSER_LAUNCH',
  'NETWORK_OR_DEPENDENCY',
  'TIMEOUT',
  'CONFIGURATION',
  'UNKNOWN',
] as const;

export type ExecutionFailureCategory = (typeof EXECUTION_FAILURE_CATEGORIES)[number];

export interface ExecutionFailureClassification {
  category: ExecutionFailureCategory;
  timeoutOperation: string | null;
  retryable: boolean;
  reason: string;
}

const TEARDOWN_APPENDIX = /\n\s*Tearing down ["']context["']/i;

export function stripTeardownAppendix(text: string): string {
  const index = text.search(TEARDOWN_APPENDIX);
  if (index === -1) return text;
  return text.slice(0, index);
}

function firstLine(text: string): string {
  return (
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? ''
  );
}

export function timeoutOperationFromText(text: string): string | null {
  if (/browserContext\.newPage/i.test(text)) return 'browserContext.newPage';
  if (/browserType\.launch/i.test(text)) return 'browserType.launch';
  if (/page\.goto|waiting for navigation/i.test(text)) return 'page.goto';
  if (/locator\.|waiting for locator|waiting for selector|getByRole|getByTestId|getByLabel|getByText/i.test(text)) {
    return 'locator';
  }
  if (/toHaveURL/i.test(text)) return 'expect.toHaveURL';
  if (/toBeVisible|toBeEnabled|toBeHidden|toHaveCount/i.test(text)) return 'expect.locator';
  if (/Tearing down ["']context["']/i.test(text) || /browserContext\.close/i.test(text)) return 'context.close';
  if (/Test timeout of \d+ms exceeded/i.test(text)) return 'test';
  return null;
}

function isLifecycleText(text: string): boolean {
  return /browserContext\.newPage|target page, context or browser has been closed|browser has been closed|target closed|browserContext\.close|Tearing down ["']context["']/i.test(
    text
  );
}

export function classifyExecutionFailure(input: {
  errorMessage?: string | null;
  stackTrace?: string | null;
  durationMs?: number | null;
}): ExecutionFailureClassification {
  const full = `${input.errorMessage ?? ''}\n${input.stackTrace ?? ''}`;
  const operational = stripTeardownAppendix(full);
  const primary = firstLine(operational);
  const operation = timeoutOperationFromText(operational) ?? timeoutOperationFromText(full);

  if (/requires_configuration|qa_username|qa_password|not configured|auth contract is absent/i.test(operational)) {
    return {
      category: 'CONFIGURATION',
      timeoutOperation: null,
      retryable: false,
      reason: 'Missing credentials or configuration. Not a product defect and not retried.',
    };
  }

  if (/browserType\.launch|executable doesn't exist|playwright install/i.test(operational)) {
    return {
      category: 'BROWSER_LAUNCH',
      timeoutOperation: 'browserType.launch',
      retryable: false,
      reason: 'Browser launch failed before a page action. Not a product defect.',
    };
  }

  if (
    /econnrefused|enotfound|econnreset|etimedout|eai_again|getaddrinfo|socket hang up|net::err_|cannot find module|module not found/i.test(
      operational
    ) ||
    DNS_FAILURE_TEXT.test(operational)
  ) {
    return {
      category: 'NETWORK_OR_DEPENDENCY',
      timeoutOperation: operation === 'page.goto' ? 'page.goto' : null,
      retryable:
        /net::err_|econnrefused|econnreset|socket hang up|etimedout/i.test(operational) ||
        DNS_FAILURE_TEXT.test(operational),
      reason: 'Network or dependency failure. Not a product assertion.',
    };
  }

  const namedStep = operation === 'page.goto' || operation === 'locator' || operation === 'expect.locator' || operation === 'expect.toHaveURL';
  const lifecyclePrimary = isLifecycleText(primary) && !namedStep;
  if (lifecyclePrimary || (isLifecycleText(operational) && !namedStep && !/expected:|received:/i.test(operational))) {
    return {
      category: 'BROWSER_LIFECYCLE',
      timeoutOperation: operation ?? 'browserContext.newPage',
      retryable: true,
      reason: 'Browser or context was closed or teardown failed. Retryable infrastructure failure, not product behavior.',
    };
  }

  if (/timeout/i.test(operational) && namedStep) {
    return {
      category: 'TIMEOUT',
      timeoutOperation: operation,
      retryable: operation === 'page.goto',
      reason: `Timeout while running ${operation}. The timeout is not classified as a product defect.`,
    };
  }

  if (/timeout/i.test(operational) && operation === 'test') {
    return {
      category: 'TIMEOUT',
      timeoutOperation: 'test',
      retryable: false,
      reason: 'The test timed out and the error did not name a page action. Not a product defect.',
    };
  }

  if (/expected:|received:|expect\(/i.test(operational)) {
    return {
      category: 'ASSERTION_MISMATCH',
      timeoutOperation: null,
      retryable: false,
      reason: 'Assertion mismatch. A retry must not report this as a pass.',
    };
  }

  if (/axe violation|content-security-policy|missing-h1|page should contain a level-one heading/i.test(operational)) {
    return {
      category: 'PRODUCT_BEHAVIOR',
      timeoutOperation: null,
      retryable: false,
      reason: 'Captured product behavior. Not an infrastructure retry.',
    };
  }

  if (operation === 'locator') {
    return {
      category: 'LOCATOR_OR_SCRIPT',
      timeoutOperation: 'locator',
      retryable: false,
      reason: 'Locator or test-script failure. Not a product defect.',
    };
  }

  return {
    category: 'UNKNOWN',
    timeoutOperation: operation,
    retryable: false,
    reason: 'The failed step was not identified. Needs review and is not a product defect.',
  };
}
