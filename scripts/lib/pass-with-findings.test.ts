import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPassWithFindingsEligibleStage, qualifiesForPassWithFindings } from './pass-with-findings';
import { rollupStageGroups } from './suite-status';
import { resolveStageOutcome } from '../orchestrator/stage-outcome';
import { buildSuiteRollup } from '../orchestrator/suite-rollup';
import { passWithFindingsLegend } from './qa-report/methodology';

const fail = (severity: string) => ({ status: 'FAIL', severity });
const pass = { status: 'PASS', severity: 'info' };

test('eligible: findings > 0, no Critical/High, under the rate', () => {
  const stats = { failCount: 1, passCount: 100, warningCount: 10, findings: [fail('medium'), pass] };
  assert.equal(qualifiesForPassWithFindings(stats, 0.02), true);
});

test('not eligible: no findings, a High finding, too many findings, or unknown severity', () => {
  assert.equal(qualifiesForPassWithFindings({ failCount: 0, passCount: 100 }, 0.02), false);
  assert.equal(qualifiesForPassWithFindings({ failCount: 1, passCount: 100, findings: [fail('high')] }, 0.02), false);
  assert.equal(qualifiesForPassWithFindings({ failCount: 1, passCount: 100, findings: [fail('critical')] }, 0.02), false);
  assert.equal(qualifiesForPassWithFindings({ failCount: 5, passCount: 95, findings: [fail('low')] }, 0.02), false);
  assert.equal(qualifiesForPassWithFindings({ failCount: 1, passCount: 100 }, 0.02), false);
  assert.equal(qualifiesForPassWithFindings({ failCount: 1, passCount: 100, findings: [{ status: 'FAIL' }] }, 0.02), false);
});

test('the threshold is a parameter, not hardcoded', () => {
  const stats = { failCount: 3, passCount: 97, findings: [fail('low')] };
  assert.equal(qualifiesForPassWithFindings(stats, 0.02), false);
  assert.equal(qualifiesForPassWithFindings(stats, 0.05), true);
});

test('only content, seo, console-network, smoke and localization are eligible stages', () => {
  for (const key of ['content', 'seo', 'console-network', 'smoke', 'localization']) {
    assert.equal(isPassWithFindingsEligibleStage(key), true);
  }
  for (const key of ['security', 'accessibility', 'visual', 'responsive', 'e2e']) {
    assert.equal(isPassWithFindingsEligibleStage(key), false);
  }
});

test('stage rollup counts PASS_WITH_FINDINGS as passed, never failed', () => {
  const groups = rollupStageGroups([
    { name: 'Content QA', status: 'PASS_WITH_FINDINGS' },
    { name: 'Security QA', status: 'FAIL' },
  ]);
  assert.deepEqual(groups.passed, ['Content QA']);
  assert.deepEqual(groups.failed, ['Security QA']);
});

test('a PASS_WITH_FINDINGS content tally does not force OVERALL FAIL; security with the same tally still fails', () => {
  const tally = { failCount: 1, passCount: 100, warningCount: 0, blockedCount: 0, findings: [fail('medium')] };
  const stage = (key: string, status: string) =>
    ({ id: 1, key, name: key, status, exitCode: 0, startedAt: '', finishedAt: '', completedAt: '', durationMs: 0 }) as never;
  const base = [stage('e2e', 'PASS'), stage('accessibility', 'PASS'), stage('visual', 'PASS'), stage('responsive', 'PASS'), stage('content', 'PASS_WITH_FINDINGS')];
  const soft = buildSuiteRollup(base, { content: tally, security: { ...tally, failCount: 0, findings: [] }, coveragePercent: 90 });
  assert.equal(soft.lines.find((l) => l.label === 'SEO')?.status, 'PASS_WITH_FINDINGS');
  const security = buildSuiteRollup(base, { content: tally, security: tally, coveragePercent: 90 });
  assert.equal(security.lines.find((l) => l.label === 'SECURITY')?.status, 'FAIL');
});

test('stage outcome keeps FAIL for a non-eligible stage', () => {
  const outcome = resolveStageOutcome({ key: 'security', processStatus: 'FAIL', processFailed: true, reportsRoot: 'Z:/nonexistent' });
  assert.equal(outcome.status, 'FAIL');
});

test('the legend states the configured threshold', () => {
  assert.match(passWithFindingsLegend(0.02), /PASS_WITH_FINDINGS \(amber\).*less than 2% of the checks/);
  assert.match(passWithFindingsLegend(0.035), /3\.5%/);
});
