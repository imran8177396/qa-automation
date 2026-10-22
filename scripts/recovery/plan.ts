import type { FailureClass } from '../failures/types';
import type { RecoveryPlan, RecoveryStrategy } from './types';

export interface RecoveryInput {
  id: string;
  testId: string;
  classification: FailureClass | string;
  excerpt: string;
  authBlocked?: boolean;
  manualGate?: boolean;
}

const HTTP_TEXT = /\bHTTP\s*[45]\d\d\b|\bstatus(?:\s+code)?\s*[:=]?\s*[45]\d\d\b/i;
const DATA_CONFLICT = /duplicate key|unique constraint|already exists|test data conflict/i;
const AUTH_BLOCK = /captcha|one-time|mfa|multi-factor|manual authentication|credentials were not supplied/i;
const EVIDENCE_MISSING = /screenshot .*not present|trace .*not present|report .*could not|NOT_AVAILABLE/i;

const UNSAFE_ACTION = /submit order|place order|checkout|purchase|real payment|\bpay\b|delete record|delete account|drop table/i;
const SECRET_TEXT = /password\s*[:=]\s*\S+|authorization:\s*\S+|bearer\s+\S+|cookie:\s*\S+/gi;

export function redactDiagnostics(text: string): string {
  return text.replace(SECRET_TEXT, '[REDACTED]');
}

function plan(
  input: RecoveryInput,
  strategy: RecoveryStrategy,
  observation: string,
  probableCause: string,
  reason: string,
  confidence: 'high' | 'medium' | 'low' = 'medium',
  evidence: string[] = ['captured error excerpt']
): RecoveryPlan {
  const excerpt = redactDiagnostics(input.excerpt);
  const unsafe = UNSAFE_ACTION.test(excerpt);
  const retryAllowed =
    !unsafe &&
    !input.authBlocked &&
    !input.manualGate &&
    (strategy === 'retry-readonly' || strategy === 'relaunch-browser' || strategy === 'reauth-once');
  const finalStrategy = unsafe && retryAllowed ? 'blocked' : strategy;
  return {
    failureId: input.id,
    testId: input.testId,
    observation,
    probableCause,
    facts: [observation],
    hypothesis: probableCause,
    confidence,
    supportingEvidence: [redactDiagnostics(input.excerpt), ...evidence],
    confirmed: false,
    strategy: unsafe ? 'blocked' : finalStrategy,
    reason: unsafe ? 'Unsafe or non-idempotent action. Automatic retry is rejected.' : reason,
    originalStatus: 'FAIL',
    retryAllowed: unsafe ? false : retryAllowed,
    maxAttempts: 1,
    attempts: [],
    finalStatus: 'NOT_RETRIED',
    selectorProposal: null,
  };
}

/** Map a classified failure to one bounded strategy. Does not run it. */
export function planRecovery(input: RecoveryInput): RecoveryPlan {
  const text = redactDiagnostics(input.excerpt);
  const safeInput = { ...input, excerpt: text };
  if (input.manualGate || AUTH_BLOCK.test(text)) {
    return plan(
      input,
      'blocked',
      'Authentication is blocked or a manual gate was observed.',
      'MFA, CAPTCHA, or missing credentials. Not confirmed as a product defect.',
      'No retry and no auth bypass.',
      'high',
      ['auth gate text']
    );
  }
  if (DATA_CONFLICT.test(text)) {
    return plan(
      safeInput,
      'blocked',
      'The error text describes a data conflict.',
      'Test data may already exist. Cause is not confirmed.',
      'No delete and no retry.'
    );
  }
  if (input.classification === 'FLAKY') {
    return plan(
      input,
      'none',
      'Attempts already include both a failure and a pass.',
      'Intermittent. Not a first-attempt pass.',
      'No further retry.'
    );
  }
  if (input.classification === 'ASSERTION_FAILURE') {
    return plan(
      input,
      'none',
      'An assertion mismatched after the page was reached.',
      'Product behavior or a wrong expect. Which one is not confirmed.',
      'The expected result is not changed.'
    );
  }
  if (input.classification === 'ELEMENT_TIMEOUT') {
    const row = plan(
      input,
      'propose-selector',
      'A locator wait timed out.',
      'The DOM may have changed, or the element was slow. Not confirmed.',
      'Selector alternatives are review-only and are not applied.'
    );
    row.retryAllowed = false;
    return row;
  }
  if (HTTP_TEXT.test(text)) {
    return plan(
      input,
      'none',
      'An HTTP 4xx or 5xx status was captured.',
      'Contract or environment. The expected status is not changed.',
      'No retry against a different host.'
    );
  }
  if (input.classification === 'NETWORK_ERROR') {
    return plan(
      input,
      'none',
      'A connection or DNS error was captured.',
      'Environment or dependency outage. Not confirmed as a product defect.',
      'No retry against another host.'
    );
  }
  if (input.classification === 'ENVIRONMENT') {
    return plan(
      input,
      'relaunch-browser',
      'The browser failed to launch or was closed.',
      'Environment. Not confirmed as a product defect.',
      'One new browser launch is allowed. The test is not weakened.'
    );
  }
  if (input.classification === 'NAVIGATION_TIMEOUT') {
    return plan(
      input,
      'retry-readonly',
      'Navigation or the test timed out.',
      'Slow host, redirect, or a bad URL. Not confirmed.',
      'One read-only reload of the same URL is allowed.'
    );
  }
  if (/session expired|session expiry/i.test(text) && !input.authBlocked) {
    return plan(
      input,
      'reauth-once',
      'Session expiry text was captured.',
      'The session may have ended. Not confirmed.',
      'One re-login is allowed only when orchestration already permits it.'
    );
  }
  if (EVIDENCE_MISSING.test(text) || input.classification === 'UNKNOWN') {
    return plan(
      input,
      'none',
      input.classification === 'UNKNOWN' ? 'The failure class is unknown.' : 'Evidence or a report artifact was missing.',
      'Cause is not confirmed.',
      'Missing evidence is NOT_AVAILABLE. It is not a pass.'
    );
  }
  return plan(input, 'none', `Classified as ${input.classification}.`, 'Cause is not confirmed.', 'No recovery strategy applies.');
}
