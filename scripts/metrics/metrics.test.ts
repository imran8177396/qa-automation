import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assertMetricsInvariants, computeRunMetrics, decideRelease } from './calculate';
import type { MetricsTestCase, ReleasePolicy } from './types';

function testCase(partial: Partial<MetricsTestCase> & Pick<MetricsTestCase, 'testCaseId' | 'finalStatus'>): MetricsTestCase {
  return {
    attemptStatuses: [partial.finalStatus],
    assertionRan: true,
    evidencePresent: true,
    ...partial,
  };
}

const policy = (partial: Partial<ReleasePolicy> = {}): ReleasePolicy => ({
  version: 'release-policy/v1',
  requiredModules: [],
  prohibitedStates: [],
  requireEvidenceForProductOutcomes: false,
  ...partial,
});

describe('run metrics', () => {
  it('returns NOT_MEASURED for a zero product-pass denominator', () => {
    const metrics = computeRunMetrics({ cases: [] });
    assert.equal(metrics.productPassRate.percent, null);
    assert.equal(metrics.productPassRate.denominator, 0);
    assert.match(metrics.productPassRate.display, /NOT_MEASURED \(0\/0/);
    assert.match(metrics.productPassRate.display, /excludes/);
    assert.equal(metrics.invariants.ok, true);
  });

  it('does not invent a pass rate when nothing was executed', () => {
    const metrics = computeRunMetrics({
      cases: [testCase({ testCaseId: 'a', finalStatus: 'NOT_EXECUTED' }), testCase({ testCaseId: 'b', finalStatus: 'BLOCKED' })],
    });
    assert.equal(metrics.productPassRate.percent, null);
    assert.equal(metrics.productExecutionCoverage.percent, 0);
    assert.equal(metrics.productExecutionCoverage.display.startsWith('0% (0/2'), true);
    assert.equal(metrics.categories.BLOCKED, 1);
    assert.equal(metrics.categories.NOT_EXECUTED, 1);
  });

  it('measures an all-pass run as 100% of product outcomes and coverage', () => {
    const metrics = computeRunMetrics({
      cases: [testCase({ testCaseId: 'a', finalStatus: 'PASSED' }), testCase({ testCaseId: 'b', finalStatus: 'PASSED' })],
    });
    assert.equal(metrics.productPassRate.percent, 100);
    assert.equal(metrics.productExecutionCoverage.percent, 100);
    assert.match(metrics.productPassRate.display, /100% \(2\/2/);
  });

  it('measures an all-fail product run as 0% without counting it as coverage of passes', () => {
    const metrics = computeRunMetrics({
      cases: [testCase({ testCaseId: 'a', finalStatus: 'FAILED_PRODUCT' }), testCase({ testCaseId: 'b', finalStatus: 'FAILED_PRODUCT' })],
    });
    assert.equal(metrics.productPassRate.percent, 0);
    assert.match(metrics.productPassRate.display, /0% \(0\/2/);
    assert.equal(metrics.productExecutionCoverage.percent, 100);
    assert.match(metrics.productExecutionCoverage.display, /100% \(2\/2/);
  });

  it('keeps environment-only failures out of the product pass rate and names that denominator', () => {
    const metrics = computeRunMetrics({
      cases: [
        testCase({ testCaseId: 'env-1', finalStatus: 'ERROR_ENVIRONMENT' }),
        testCase({ testCaseId: 'env-2', finalStatus: 'ERROR_ENVIRONMENT' }),
      ],
    });
    assert.equal(metrics.productPassRate.percent, null);
    assert.equal(metrics.categories.FAILED_PRODUCT, 0);
    assert.equal(metrics.environmentFailureRate.percent, 100);
    assert.match(metrics.environmentFailureRate.display, /100% \(2\/2/);
    assert.match(metrics.environmentFailureRate.display, /FAILED_PRODUCT is not an environment failure/);
    assert.equal(metrics.productExecutionCoverage.percent, 0);
  });

  it('separates mixed product, environment, blocked, skipped, and review outcomes', () => {
    const metrics = computeRunMetrics({
      cases: [
        testCase({ testCaseId: 'pass', finalStatus: 'PASSED' }),
        testCase({ testCaseId: 'fail', finalStatus: 'FAILED_PRODUCT' }),
        testCase({ testCaseId: 'env', finalStatus: 'ERROR_ENVIRONMENT' }),
        testCase({ testCaseId: 'auto', finalStatus: 'ERROR_AUTOMATION' }),
        testCase({ testCaseId: 'blocked', finalStatus: 'BLOCKED' }),
        testCase({ testCaseId: 'skip', finalStatus: 'SKIPPED' }),
        testCase({ testCaseId: 'na', finalStatus: 'NOT_APPLICABLE' }),
        testCase({ testCaseId: 'none', finalStatus: 'NOT_EXECUTED' }),
        testCase({ testCaseId: 'review', finalStatus: 'NEEDS_REVIEW' }),
      ],
    });
    assert.equal(metrics.uniqueTestCases, 9);
    assert.equal(Object.values(metrics.categories).reduce((sum, value) => sum + value, 0), 9);
    assert.equal(metrics.productPassRate.percent, 50);
    assert.match(metrics.productPassRate.display, /50% \(1\/2/);
    assert.equal(metrics.productExecutionCoverage.numerator, 2);
    assert.equal(metrics.productExecutionCoverage.denominator, 8);
    assert.equal(metrics.environmentFailureRate.numerator, 1);
    assert.equal(metrics.categories.BLOCKED, 1);
    assert.equal(metrics.categories.SKIPPED, 1);
    assert.equal(metrics.categories.NOT_APPLICABLE, 1);
    assert.equal(metrics.categories.NEEDS_REVIEW, 1);
  });

  it('does not let retries or duplicate ids inflate unique coverage', () => {
    const metrics = computeRunMetrics({
      cases: [
        testCase({
          testCaseId: 'same',
          finalStatus: 'PASSED',
          attemptStatuses: ['FAILED_PRODUCT', 'PASSED'],
        }),
        testCase({
          testCaseId: 'same',
          finalStatus: 'PASSED',
          attemptStatuses: ['PASSED'],
        }),
      ],
      attemptTotal: 3,
    });
    assert.equal(metrics.uniqueTestCases, 1);
    assert.equal(metrics.attemptCount, 3);
    assert.equal(metrics.productExecutionCoverage.denominator, 1);
    assert.equal(metrics.flakyTestRate.numerator, 1);
    assert.equal(metrics.flakyTestRate.denominator, 1);
    assertMetricsInvariants(metrics, 3);
  });

  it('does not raise coverage when generated tests are unexecuted', () => {
    const before = computeRunMetrics({
      cases: [testCase({ testCaseId: 'live', finalStatus: 'PASSED' })],
    });
    const after = computeRunMetrics({
      cases: [
        testCase({ testCaseId: 'live', finalStatus: 'PASSED' }),
        testCase({
          testCaseId: 'generated',
          finalStatus: 'NOT_EXECUTED',
          attemptStatuses: ['NOT_EXECUTED'],
          generatedUnexecuted: true,
        }),
      ],
    });
    assert.equal(after.productExecutionCoverage.percent, before.productExecutionCoverage.percent);
    assert.equal(after.generatedUnexecuted, 1);
    assert.equal(after.uniqueTestCases, before.uniqueTestCases);
  });

  it('does not count a pass or product failure that never reached an evidenced assertion', () => {
    const metrics = computeRunMetrics({
      cases: [
        testCase({ testCaseId: 'no-assertion', finalStatus: 'PASSED', assertionRan: false, evidencePresent: true }),
        testCase({ testCaseId: 'no-evidence', finalStatus: 'FAILED_PRODUCT', assertionRan: true, evidencePresent: false }),
      ],
    });
    assert.equal(metrics.categories.PASSED, 0);
    assert.equal(metrics.categories.FAILED_PRODUCT, 0);
    assert.equal(metrics.categories.NEEDS_REVIEW, 2);
    assert.equal(metrics.productPassRate.percent, null);
    assert.equal(metrics.productExecutionCoverage.percent, 0);
  });

  it('leaves requirement coverage unmeasured until requirements are supplied', () => {
    const missing = computeRunMetrics({ cases: [testCase({ testCaseId: 'a', finalStatus: 'PASSED' })] });
    assert.equal(missing.requirementCoverage.percent, null);
    assert.match(missing.requirementCoverage.display, /NOT_MEASURED/);
    const measured = computeRunMetrics({
      cases: [],
      requirements: [
        { id: 'REQ-1', inScope: true, evidenceRefs: ['reports/evidence/a.png'] },
        { id: 'REQ-2', inScope: true, evidenceRefs: [] },
        { id: 'REQ-3', inScope: false, evidenceRefs: ['ignored'] },
      ],
    });
    assert.equal(measured.requirementCoverage.percent, 50);
    assert.match(measured.requirementCoverage.display, /50% \(1\/2/);
  });

  it('rejects an attempt total that does not match history', () => {
    const metrics = computeRunMetrics({
      cases: [testCase({ testCaseId: 'a', finalStatus: 'PASSED' })],
      attemptTotal: 4,
    });
    assert.equal(metrics.invariants.ok, false);
    assert.throws(() => assertMetricsInvariants(metrics, 4), /execution history/);
  });
});

describe('release policy', () => {
  const passing = computeRunMetrics({
    cases: [testCase({ testCaseId: 'a', finalStatus: 'PASSED' })],
  });

  it('is not configured when the policy has no rules', () => {
    const decision = decideRelease(passing, policy());
    assert.equal(decision.status, 'NOT_CONFIGURED');
    assert.match(decision.reasons[0] ?? '', /not a product pass/);
  });

  it('blocks a missing required module and repeats the same decision for the same inputs', () => {
    const rules = policy({ version: 'release-policy/v1', requiredModules: ['e2e', 'accessibility'] });
    const first = decideRelease(passing, rules, { modulesPresent: ['e2e'] });
    const second = decideRelease(passing, rules, { modulesPresent: ['e2e'] });
    assert.equal(first.status, 'BLOCKED');
    assert.deepEqual(first, second);
    assert.match(first.reasons.join(' '), /accessibility/);
  });

  it('fails all-fail product data against a pass-rate threshold and passes all-pass data', () => {
    const failed = computeRunMetrics({
      cases: [testCase({ testCaseId: 'a', finalStatus: 'FAILED_PRODUCT' })],
    });
    const rules = policy({ minProductPassRatePercent: 100 });
    assert.equal(decideRelease(failed, rules).status, 'FAIL');
    assert.equal(decideRelease(passing, rules).status, 'PASS');
  });

  it('blocks when a configured rate was not measured', () => {
    const idle = computeRunMetrics({ cases: [] });
    const decision = decideRelease(idle, policy({ minProductPassRatePercent: 90 }));
    assert.equal(decision.status, 'BLOCKED');
    assert.match(decision.reasons.join(' '), /not measured/);
  });

  it('fails prohibited blocked outcomes and unmeasured critical defects as blocked', () => {
    const blockedCases = computeRunMetrics({
      cases: [testCase({ testCaseId: 'a', finalStatus: 'BLOCKED' })],
    });
    assert.equal(
      decideRelease(blockedCases, policy({ prohibitedStates: ['BLOCKED'] })).status,
      'FAIL'
    );
    assert.equal(
      decideRelease(passing, policy({ maxUnresolvedCriticalDefects: 0 }), { unresolvedCriticalDefects: null }).status,
      'BLOCKED'
    );
  });

  it('fails when evidence is required and a product outcome was downgraded to review', () => {
    const metrics = computeRunMetrics({
      cases: [testCase({ testCaseId: 'a', finalStatus: 'PASSED', evidencePresent: false })],
    });
    const decision = decideRelease(metrics, policy({ requireEvidenceForProductOutcomes: true }));
    assert.equal(metrics.categories.NEEDS_REVIEW, 1);
    assert.equal(decision.status, 'FAIL');
    assert.equal(decision.policyVersion, 'release-policy/v1');
  });
});
