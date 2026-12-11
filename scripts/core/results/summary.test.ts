import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildCanonicalAttempt } from './identity';
import { finalizeAllTestCases } from './outcome';
import { summarizeCanonicalOutcomes } from './summary';
import type { AttemptDraft } from './types';

function attempt(partial: Partial<AttemptDraft> & Pick<AttemptDraft, 'testCaseId' | 'sourceStatus'>) {
  return buildCanonicalAttempt({
    runId: 'run-1',
    projectId: 'default',
    environmentId: 'development',
    module: 'ui',
    testCategory: 'e2e',
    targetUrl: 'https://example.test/',
    assertionRan: true,
    evidence: [{ kind: 'log', path: 'reports/evidence/a.log', available: true }],
    errorMessage: 'Expected 1 to equal 2',
    ...partial,
  });
}

describe('canonical summary derivation', () => {
  it('counts final test-case outcomes, not retry attempts', () => {
    const attempts = [
      attempt({ testCaseId: 'TC-pass', sourceStatus: 'PASS', attemptNumber: 0 }),
      attempt({ testCaseId: 'TC-pass', sourceStatus: 'PASS', attemptNumber: 1 }),
      attempt({
        testCaseId: 'TC-fail',
        sourceStatus: 'FAIL',
        attemptNumber: 0,
        ownerClassification: 'APPLICATION',
      }),
    ];
    const summary = summarizeCanonicalOutcomes({
      projectId: 'default',
      environmentId: 'development',
      runId: 'run-1',
      targetUrl: 'https://example.test/',
      attemptCount: attempts.length,
      outcomes: finalizeAllTestCases(attempts),
    });
    assert.equal(summary.attemptCount, 3);
    assert.equal(summary.testCaseCount, 2);
    assert.equal(summary.passedCount, 1);
    assert.equal(summary.failedProductCount, 1);
    assert.equal(summary.byStatus.PASSED, 1);
    assert.notEqual(summary.passedCount, 2);
  });

  it('computes product pass rate from PASSED and FAILED_PRODUCT only', () => {
    const attempts = [
      attempt({ testCaseId: 'TC-1', sourceStatus: 'PASS' }),
      attempt({ testCaseId: 'TC-2', sourceStatus: 'PASS' }),
      attempt({ testCaseId: 'TC-3', sourceStatus: 'FAIL', ownerClassification: 'APPLICATION' }),
      attempt({ testCaseId: 'TC-4', sourceStatus: 'FAIL', ownerClassification: 'ENVIRONMENT' }),
      attempt({ testCaseId: 'TC-5', sourceStatus: 'SKIPPED' }),
      attempt({ testCaseId: 'TC-6', sourceStatus: 'NOT_TESTED' }),
      attempt({ testCaseId: 'TC-7', sourceStatus: 'FAIL' }),
    ];
    const summary = summarizeCanonicalOutcomes({
      projectId: 'default',
      environmentId: 'development',
      runId: 'run-1',
      targetUrl: 'https://example.test/',
      attemptCount: attempts.length,
      outcomes: finalizeAllTestCases(attempts),
    });
    assert.equal(summary.passedCount, 2);
    assert.equal(summary.failedProductCount, 1);
    assert.equal(summary.errorEnvironmentCount, 1);
    assert.equal(summary.skippedCount, 1);
    assert.equal(summary.notExecutedCount, 1);
    assert.equal(summary.needsReviewCount, 1);
    assert.equal(summary.productPassRateNumerator, 2);
    assert.equal(summary.productPassRateDenominator, 3);
    assert.equal(summary.productPassRatePercent, 66.7);
    assert.notEqual(summary.failedProductCount, summary.errorEnvironmentCount + 1);
    assert.notEqual(summary.productPassRatePercent, 50);
  });

  it('does not treat missing product outcomes as a 0% product pass rate', () => {
    const attempts = [attempt({ testCaseId: 'TC-skip', sourceStatus: 'SKIPPED' })];
    const summary = summarizeCanonicalOutcomes({
      projectId: 'default',
      environmentId: 'development',
      runId: 'run-1',
      targetUrl: 'https://example.test/',
      attemptCount: 1,
      outcomes: finalizeAllTestCases(attempts),
    });
    assert.equal(summary.productPassRatePercent, null);
    assert.equal(summary.productPassRateDenominator, 0);
  });
});
