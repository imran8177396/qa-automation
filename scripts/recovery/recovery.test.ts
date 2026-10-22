import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { planRecovery, redactDiagnostics } from './plan';
import { recordAttempt } from './recover';
import { proposeSelectors } from './selector-proposal';

describe('failure recovery policy', () => {
  it('does not retry an assertion mismatch or a flaky result', () => {
    const assertion = planRecovery({
      id: 'f1',
      testId: 't1',
      classification: 'ASSERTION_FAILURE',
      excerpt: 'expected 1 received 2',
    });
    const flaky = planRecovery({
      id: 'f2',
      testId: 't2',
      classification: 'FLAKY',
      excerpt: 'attempt 1 failed, attempt 2 passed',
    });
    assert.equal(assertion.strategy, 'none');
    assert.equal(assertion.retryAllowed, false);
    assert.equal(assertion.originalStatus, 'FAIL');
    assert.equal(assertion.confirmed, false);
    assert.equal(flaky.retryAllowed, false);
  });

  it('blocks MFA and data-conflict retries', () => {
    const mfa = planRecovery({
      id: 'f3',
      testId: 't3',
      classification: 'UNKNOWN',
      excerpt: 'Manual authentication step required.',
    });
    const data = planRecovery({
      id: 'f4',
      testId: 't4',
      classification: 'ASSERTION_FAILURE',
      excerpt: 'duplicate key value violates unique constraint',
    });
    assert.equal(mfa.strategy, 'blocked');
    assert.equal(data.strategy, 'blocked');
    assert.match(data.reason, /No delete/);
  });

  it('allows one read-only navigation retry and one browser relaunch', () => {
    const navigation = planRecovery({
      id: 'f5',
      testId: 't5',
      classification: 'NAVIGATION_TIMEOUT',
      excerpt: 'page.goto timeout',
    });
    const browser = planRecovery({
      id: 'f6',
      testId: 't6',
      classification: 'ENVIRONMENT',
      excerpt: 'browser has been closed',
    });
    assert.equal(navigation.strategy, 'retry-readonly');
    assert.equal(navigation.retryAllowed, true);
    assert.equal(browser.strategy, 'relaunch-browser');
  });

  it('refuses a selector proposal that is not unique', () => {
    const proposal = proposeSelectors({
      pageUrl: 'http://127.0.0.1:4173/',
      failedLocator: '#old',
      elements: [
        { page: 'http://127.0.0.1:4173/', locator: '#old', accessibleName: 'Save', elementKind: 'button', locatorStable: true },
        { page: 'http://127.0.0.1:4173/', locator: '#other', accessibleName: 'Save', elementKind: 'button', locatorStable: true },
      ],
    });
    assert.equal(proposal.status, 'requires-review');
    assert.equal(proposal.applied, false);
    assert.equal(proposal.candidates.length, 0);
  });

  it('proposes one role locator and does not apply it', () => {
    const proposal = proposeSelectors({
      pageUrl: 'http://127.0.0.1:4173/',
      failedLocator: '#old',
      elements: [
        { page: 'http://127.0.0.1:4173/', locator: '#old', accessibleName: 'Save', elementKind: 'button', locatorStable: true },
      ],
    });
    assert.equal(proposal.status, 'eligible');
    assert.equal(proposal.applied, false);
    assert.match(proposal.candidates[0]?.locator ?? '', /getByRole\('button'/);
  });

  it('rejects an unsafe payment retry and redacts secrets', () => {
    const payment = planRecovery({
      id: 'pay',
      testId: 'pay',
      classification: 'NAVIGATION_TIMEOUT',
      excerpt: 'checkout submit order password=secret-value',
    });
    assert.equal(payment.strategy, 'blocked');
    assert.equal(payment.retryAllowed, false);
    assert.equal(payment.supportingEvidence.join(' ').includes('secret-value'), false);
    assert.match(redactDiagnostics('bearer abc.def'), /REDACTED/);
  });

  it('keeps the original FAIL when recovery passes and rejects a second attempt', () => {
    const navigation = planRecovery({
      id: 'nav',
      testId: 'nav',
      classification: 'NAVIGATION_TIMEOUT',
      excerpt: 'page.goto timeout',
    });
    const recovered = recordAttempt(navigation, 'passed', 'Retest passed.');
    assert.equal(recovered.finalStatus, 'RECOVERED_AFTER_FAILURE');
    assert.equal(recovered.originalStatus, 'FAIL');
    assert.equal(recovered.attempts.length, 1);
    const second = recordAttempt(recovered, 'passed', 'again');
    assert.equal(second.attempts[1]?.outcome, 'rejected');
    assert.equal(second.originalStatus, 'FAIL');
  });

  it('records a failed recovery without clearing the original failure', () => {
    const navigation = planRecovery({
      id: 'nav2',
      testId: 'nav2',
      classification: 'NAVIGATION_TIMEOUT',
      excerpt: 'navigation timeout',
    });
    const failed = recordAttempt(navigation, 'failed', 'Still timing out.');
    assert.equal(failed.finalStatus, 'RECOVERY_FAILED');
    assert.equal(failed.originalStatus, 'FAIL');
    assert.equal(failed.confirmed, false);
  });
});
