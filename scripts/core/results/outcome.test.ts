import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildCanonicalAttempt } from './identity';
import { finalizeTestCase, finalizeAllTestCases } from './outcome';
import type { AttemptDraft } from './types';

function attempt(partial: Partial<AttemptDraft> & Pick<AttemptDraft, 'testCaseId' | 'sourceStatus'> ) {
  return buildCanonicalAttempt({
    runId: 'run-1',
    projectId: 'default',
    environmentId: 'development',
    module: 'ui',
    testCategory: 'e2e',
    targetUrl: 'https://example.test/',
    assertionRan: true,
    evidence: [{ kind: 'log', path: 'reports/evidence/a.log', available: true }],
    errorMessage: 'Expected true to be false',
    ...partial,
  });
}

describe('test-case outcome vs attempts', () => {
  it('keeps retries on retryHistory and uses the last attempt when outcomes agree', () => {
    const attempts = [
      attempt({ testCaseId: 'TC-1', sourceStatus: 'FAIL', attemptNumber: 0, ownerClassification: 'APPLICATION' }),
      attempt({ testCaseId: 'TC-1', sourceStatus: 'FAIL', attemptNumber: 1, ownerClassification: 'APPLICATION' }),
    ];
    const outcome = finalizeTestCase(attempts);
    assert.equal(outcome.finalStatus, 'FAILED_PRODUCT');
    assert.equal(outcome.attemptIds.length, 2);
    assert.equal(outcome.retryHistory.length, 2);
    assert.equal(outcome.retryHistory[0]?.attemptNumber, 0);
    assert.equal(outcome.retryHistory[1]?.canonicalStatus, 'FAILED_PRODUCT');
    assert.equal(attempts[0]?.canonicalStatus, 'FAILED_PRODUCT');
    assert.notEqual(outcome.attemptIds[0], outcome.attemptIds[1]);
  });

  it('does not promote a flaky PASS after a product or infrastructure failure to PASSED', () => {
    const afterProductFail = finalizeTestCase([
      attempt({ testCaseId: 'TC-2', sourceStatus: 'FAIL', attemptNumber: 0, ownerClassification: 'APPLICATION' }),
      attempt({ testCaseId: 'TC-2', sourceStatus: 'PASS', attemptNumber: 1 }),
    ]);
    assert.equal(afterProductFail.finalStatus, 'NEEDS_REVIEW');
    assert.match(afterProductFail.finalizeReason, /NEEDS_REVIEW/);

    const afterInfraFail = finalizeTestCase([
      attempt({ testCaseId: 'TC-3', sourceStatus: 'FAIL', attemptNumber: 0, ownerClassification: 'ENVIRONMENT' }),
      attempt({ testCaseId: 'TC-3', sourceStatus: 'PASS', attemptNumber: 1 }),
    ]);
    assert.equal(afterInfraFail.finalStatus, 'NEEDS_REVIEW');
    assert.equal(afterInfraFail.retryHistory[0]?.canonicalStatus, 'ERROR_ENVIRONMENT');
    assert.equal(afterInfraFail.retryHistory[1]?.canonicalStatus, 'PASSED');
  });

  it('records retest attempts separately from the retry history list', () => {
    const outcome = finalizeTestCase([
      attempt({ testCaseId: 'TC-4', sourceStatus: 'FAIL', attemptNumber: 0, ownerClassification: 'APPLICATION' }),
      attempt({
        testCaseId: 'TC-4',
        sourceStatus: 'FAIL',
        attemptNumber: 1,
        ownerClassification: 'APPLICATION',
        isRetest: true,
      }),
    ]);
    assert.equal(outcome.retestAttemptIds.length, 1);
    assert.equal(outcome.retryHistory.length, 2);
    assert.ok(outcome.retestAttemptIds[0]?.includes('::a1'));
  });

  it('finalizes each test case independently', () => {
    const outcomes = finalizeAllTestCases([
      attempt({ testCaseId: 'TC-A', sourceStatus: 'PASS', attemptNumber: 0 }),
      attempt({ testCaseId: 'TC-B', sourceStatus: 'SKIPPED', attemptNumber: 0 }),
    ]);
    assert.equal(outcomes.length, 2);
    assert.equal(outcomes.find((row) => row.testCaseId === 'TC-A')?.finalStatus, 'PASSED');
    assert.equal(outcomes.find((row) => row.testCaseId === 'TC-B')?.finalStatus, 'SKIPPED');
  });

  it('preserves historical source statuses on attempts when finalizing', () => {
    const first = attempt({ testCaseId: 'TC-5', sourceStatus: 'FAIL', attemptNumber: 0, ownerClassification: 'APPLICATION' });
    const last = attempt({ testCaseId: 'TC-5', sourceStatus: 'PASS', attemptNumber: 1 });
    const outcome = finalizeTestCase([first, last]);
    assert.equal(first.sourceStatus, 'FAIL');
    assert.equal(last.sourceStatus, 'PASS');
    assert.equal(outcome.retryHistory[0]?.sourceStatus, 'FAIL');
    assert.equal(outcome.finalStatus, 'NEEDS_REVIEW');
  });
});
