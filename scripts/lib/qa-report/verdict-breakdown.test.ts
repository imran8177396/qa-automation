import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildVerdictBreakdown, VERDICT_DIMENSIONS } from './verdict-breakdown';

test('breakdown lists all 12 dimensions in the required order', () => {
  const rows = buildVerdictBreakdown([]);
  assert.deepEqual(
    rows.map((row) => row.dimension),
    [
      'UI/E2E',
      'Visual regression',
      'Responsive',
      'Cross-browser',
      'Accessibility',
      'Security QA',
      'SEO',
      'Content QA',
      'Performance (JMeter liveness)',
      'API',
      'Workflows',
      'Regression',
    ]
  );
  assert.equal(rows.length, VERDICT_DIMENSIONS.length);
});

test('status and reason are copied from the stage, never recomputed', () => {
  const rows = buildVerdictBreakdown([
    { name: 'Visual testing', status: 'PARTIAL', exitCode: 1, reason: 'Exit code 1' },
    { name: 'Responsive testing', status: 'NOT_RUN', exitCode: null, reason: 'ENV_ISSUE — stage timed out after 90 minute(s)' },
    { name: 'SEO QA', status: 'PASS', exitCode: 0, reason: '' },
    { name: 'Postman API', status: 'NOT_EXECUTED', exitCode: null, reason: 'NOT_APPLICABLE — type CORPORATE_INFORMATIONAL' },
  ]);
  const by = Object.fromEntries(rows.map((row) => [row.dimension, row]));
  assert.equal(by['Visual regression'].status, 'PARTIAL');
  assert.match(by['Visual regression'].reason, /exited with code 1/);
  assert.equal(by['Responsive'].status, 'NOT_RUN');
  assert.match(by['Responsive'].reason, /^ENV_ISSUE/);
  assert.equal(by['SEO'].status, 'PASS');
  assert.equal(by['API'].muted, true);
  assert.equal(by['SEO'].muted, false);
});

test('a missing stage is NOT_EXECUTED with a reason, not PASS', () => {
  const row = buildVerdictBreakdown([]).find((r) => r.dimension === 'Content QA');
  assert.equal(row?.status, 'NOT_EXECUTED');
  assert.match(row?.reason ?? '', /not present/);
});
