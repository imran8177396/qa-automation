import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  buildRunTrendRows,
  judge,
  listRunSummaries,
  NO_BASELINE,
  pruneRunSummaries,
  RUN_SUMMARY_SCHEMA,
  runHistoryFileName,
  trendNote,
  writeRunSummary,
  type RunSummary,
} from './run-history';

function run(id: string, finishedAt: string, over: Partial<RunSummary> = {}): RunSummary {
  return {
    schema: RUN_SUMMARY_SCHEMA,
    executionId: id,
    startedAt: null,
    finishedAt,
    overallStatus: 'FAIL',
    canonicalPassRate: 60,
    uiExecutionPassRate: 90,
    itemCoveragePercent: 80,
    defects: { critical: 1, high: 10, medium: 20, low: 5 },
    performance: { p50Ms: 400, p90Ms: 600, p95Ms: 800 },
    stages: [{ name: 'Discovery', status: 'PASS' }],
    gitCommitSha: 'abc',
    ...over,
  };
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'history-'));

test('file name is an ISO timestamp that is legal on Windows', () => {
  assert.equal(runHistoryFileName('2026-10-31T15:57:24.123Z'), '2026-10-31T15-57-24Z.json');
});

test('a run is appended once; the same executionId is never written again and no file is rewritten', () => {
  const dir = tmp();
  const first = writeRunSummary(run('A', '2026-01-01T00:00:00Z'), { dir, keepRuns: 50 });
  assert.ok(first.file);
  const before = fs.readFileSync(first.file!, 'utf8');
  const again = writeRunSummary(run('A', '2026-01-02T00:00:00Z'), { dir, keepRuns: 50 });
  assert.equal(again.file, null);
  assert.match(again.skippedReason ?? '', /already recorded/);
  assert.equal(fs.readFileSync(first.file!, 'utf8'), before);
  // Same timestamp, different run: a suffix, not an overwrite.
  const clash = writeRunSummary(run('B', '2026-01-01T00:00:00Z'), { dir, keepRuns: 50 });
  assert.notEqual(clash.file, first.file);
  assert.equal(listRunSummaries(dir).length, 2);
});

test('pruning removes only the oldest run summaries beyond the limit and never other files or folders', () => {
  const dir = tmp();
  for (let i = 1; i <= 5; i += 1) writeRunSummary(run(`R${i}`, `2026-01-0${i}T00:00:00Z`), { dir, keepRuns: 0 });
  fs.writeFileSync(path.join(dir, '2026-10-31_20-00-00.json'), '{"uiExecutionPassRate":1}');
  fs.mkdirSync(path.join(dir, 'QA-Automation_2026-01-01'));
  const pruned = pruneRunSummaries(3, dir);
  assert.equal(pruned.length, 2);
  assert.deepEqual(
    listRunSummaries(dir).map((row) => row.summary.executionId),
    ['R3', 'R4', 'R5']
  );
  assert.ok(fs.existsSync(path.join(dir, '2026-10-31_20-00-00.json')));
  assert.ok(fs.existsSync(path.join(dir, 'QA-Automation_2026-01-01')));
  assert.deepEqual(pruneRunSummaries(0, dir), []);
});

test('with no earlier run every comparison is NO BASELINE', () => {
  const rows = buildRunTrendRows(run('now', '2026-02-01T00:00:00Z'), []);
  for (const row of rows) {
    assert.equal(row.previous, NO_BASELINE);
    assert.equal(row.delta, NO_BASELINE);
    assert.equal(row.average, NO_BASELINE);
  }
  assert.equal(trendNote([]), NO_BASELINE);
});

test('direction is judged per metric: higher pass rate is good, higher p95 and defects are bad', () => {
  assert.equal(judge(5, 'higher'), '↑ improved');
  assert.equal(judge(-5, 'higher'), '↓ worse');
  assert.equal(judge(-50, 'lower'), '↑ improved');
  assert.equal(judge(50, 'lower'), '↓ worse');
  assert.equal(judge(0, 'lower'), '→ unchanged');
});

test('previous-run deltas, and the average only once two earlier runs exist', () => {
  const prev = run('p', '2026-01-02T00:00:00Z', { canonicalPassRate: 60, performance: { p50Ms: 400, p90Ms: 600, p95Ms: 800 } });
  const now = run('now', '2026-01-03T00:00:00Z', { canonicalPassRate: 66.8, performance: { p50Ms: 450, p90Ms: 600, p95Ms: 700 } });
  const one = buildRunTrendRows(now, [prev]);
  const rate = one.find((row) => row.metric.startsWith('Canonical'))!;
  assert.deepEqual([rate.previous, rate.delta, rate.direction], ['60', '+6.8', '↑ improved']);
  assert.equal(rate.average, NO_BASELINE);
  assert.equal(one.find((row) => row.metric === 'p95 (ms)')!.direction, '↑ improved');
  assert.equal(one.find((row) => row.metric === 'p50 (ms)')!.direction, '↓ worse');

  const older = run('o', '2026-01-01T00:00:00Z', { canonicalPassRate: 50 });
  const two = buildRunTrendRows(now, [older, prev]);
  const avg = two.find((row) => row.metric.startsWith('Canonical'))!;
  assert.equal(avg.average, '55');
  assert.equal(avg.deltaVsAverage, '+11.8');
  assert.equal(avg.directionVsAverage, '↑ improved');
});

test('a metric missing on either side is NOT_AVAILABLE, not a made-up number', () => {
  const prev = run('p', '2026-01-02T00:00:00Z', { itemCoveragePercent: null });
  const rows = buildRunTrendRows(run('now', '2026-01-03T00:00:00Z'), [prev]);
  const cov = rows.find((row) => row.metric.startsWith('Item coverage'))!;
  assert.equal(cov.previous, 'NOT_AVAILABLE');
  assert.equal(cov.delta, 'NOT_AVAILABLE');
});

test('overall status row compares status words', () => {
  const rows = buildRunTrendRows(run('now', '2026-01-03T00:00:00Z', { overallStatus: 'PASS' }), [run('p', '2026-01-02T00:00:00Z')]);
  assert.equal(rows[0]?.direction, '↑ improved');
  assert.equal(rows[0]?.delta, 'FAIL → PASS');
});
