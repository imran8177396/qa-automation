import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_INFRA_RETRIES, summarizeAttempts } from './attempts';

describe('attempt ledger', () => {
  it('keeps an assertion failure failed when a later attempt passes', () => {
    const ledger = summarizeAttempts([
      { status: 'failed', errorMessage: 'expect(received).toBe(expected)\nExpected: 1\nReceived: 0' },
      { status: 'passed' },
    ]);
    assert.equal(ledger.finalStatus, 'FAILED');
    assert.equal(ledger.originalFailurePreserved, true);
    assert.equal(ledger.attempts.length, 2);
    assert.equal(ledger.attempts[0]?.retryable, false);
    assert.notEqual(ledger.finalStatus, 'PASSED');
  });

  it('records infrastructure recovery separately from a pass', () => {
    const ledger = summarizeAttempts([
      {
        status: 'failed',
        errorMessage: 'browserContext.newPage: Target page, context or browser has been closed',
      },
      { status: 'passed' },
    ]);
    assert.equal(ledger.finalStatus, 'RECOVERED');
    assert.equal(ledger.attempts[0]?.category, 'BROWSER_LIFECYCLE');
    assert.equal(ledger.attempts[0]?.retryable, true);
    assert.notEqual(ledger.finalStatus, 'PASSED');
  });

  it('bounds infrastructure retries to one extra attempt', () => {
    assert.equal(MAX_INFRA_RETRIES, 1);
  });

  it('does not treat a navigation timeout as a product pass', () => {
    const ledger = summarizeAttempts([
      {
        status: 'timedOut',
        errorMessage: 'page.goto: Timeout 35000ms exceeded.\nTearing down "context" exceeded the test timeout.',
      },
    ]);
    assert.equal(ledger.finalStatus, 'FAILED');
    assert.equal(ledger.attempts[0]?.category, 'TIMEOUT');
    assert.equal(ledger.attempts[0]?.timeoutOperation, 'page.goto');
  });

  it('leaves a missing screenshot as an unknown review item, not a product failure category', () => {
    const ledger = summarizeAttempts([{ status: 'failed', errorMessage: '' }]);
    assert.equal(ledger.finalStatus, 'FAILED');
    assert.equal(ledger.attempts[0]?.category, 'UNKNOWN');
    assert.notEqual(ledger.attempts[0]?.category, 'PRODUCT_BEHAVIOR');
  });
});
