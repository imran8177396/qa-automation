import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { planCiRun } from './plan';
import { buildCiOutcome } from './outcome';
import { compareTrend, generatedTestsAreUnexecuted, renderDashboard, type TrendPoint } from '../quality/dashboard';

function point(partial: Partial<TrendPoint> & Pick<TrendPoint, 'metricId' | 'definition' | 'scope'>): TrendPoint {
  return {
    runId: 'run-a',
    denominator: 10,
    percent: 50,
    count: null,
    ...partial,
  };
}

describe('CI triggers', () => {
  it('keeps scheduled regression complete when failed ids are present', () => {
    const plan = planCiRun({ trigger: 'scheduled-regression', failedTestIds: ['TC-1'] });
    assert.equal(plan.mandatoryRegression, true);
    assert.equal(plan.targeted, false);
    assert.ok(plan.commands.includes('npm run test:regression'));
    assert.equal(plan.exitCode, 0);
  });

  it('adds retest to smoke without dropping the smoke commands', () => {
    const plan = planCiRun({ trigger: 'pull-request-smoke', failedTestIds: ['TC-1'] });
    assert.deepEqual(plan.commands.slice(0, 2), ['npm run test:unit', 'npm run test:smoke']);
    assert.ok(plan.commands.includes('npm run retest'));
  });

  it('does not run post-deployment or an unknown webhook as a pass', () => {
    const deploy = planCiRun({ trigger: 'post-deployment', postDeployAuthorized: false });
    assert.equal(deploy.exitCode, 2);
    assert.equal(deploy.commands.length, 0);
    const webhook = planCiRun({ trigger: 'webhook', webhookCommand: 'npm run test:not-a-suite' });
    assert.equal(webhook.exitCode, 2);
    const outcome = buildCiOutcome({
      trigger: deploy.trigger,
      exitCode: deploy.exitCode,
      commands: deploy.commands,
      reason: deploy.reason,
      releaseDecision: 'NOT_CONFIGURED',
    });
    assert.equal(outcome.releaseDecision, 'NOT_CONFIGURED');
    assert.equal(outcome.schema, 'ci-outcome/v1');
  });

  it('runs an allowlisted webhook command', () => {
    const plan = planCiRun({ trigger: 'webhook', webhookCommand: 'npm run test:api' });
    assert.deepEqual(plan.commands, ['npm run test:api']);
    assert.equal(plan.exitCode, 0);
  });
});

describe('quality trends', () => {
  it('does not compare metrics whose definitions differ', () => {
    const current = point({ metricId: 'productPassRate', definition: 'PASSED ÷ (PASSED + FAILED_PRODUCT)', scope: 'schiwo' });
    const previous = point({
      runId: 'run-b',
      metricId: 'productPassRate',
      definition: 'UI executions passed ÷ executed',
      scope: 'schiwo',
      percent: 80,
    });
    const comparison = compareTrend(current, previous);
    assert.equal(comparison.comparable, false);
    assert.equal(comparison.delta, null);
  });

  it('compares the same definition and leaves generated tests unexecuted', () => {
    const current = point({ runId: 'run-2', metricId: 'productPassRate', definition: 'PASSED ÷ (PASSED + FAILED_PRODUCT)', scope: 'schiwo', percent: 40 });
    const previous = point({ metricId: 'productPassRate', definition: 'PASSED ÷ (PASSED + FAILED_PRODUCT)', scope: 'schiwo', percent: 50 });
    assert.equal(compareTrend(current, previous).delta, -10);
    const dashboard = renderDashboard([
      { runId: 'run-1', generatedCount: 4, executedGenerated: 0, points: [previous] },
      { runId: 'run-2', generatedCount: 4, executedGenerated: 0, points: [current] },
    ]);
    assert.equal(dashboard.comparablePairs[0]?.comparison.comparable, true);
    assert.equal(generatedTestsAreUnexecuted(4, 0).status, 'UNEXECUTED');
  });
});
