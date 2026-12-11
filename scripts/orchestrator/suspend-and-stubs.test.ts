import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { detectOrchestratorStaleness } from './reconcile-orchestrator-summary';
import { STAGE_TIMEOUT_MS, timeoutMsForStageKey } from './stage-timeouts';
import { buildStageStub, writeStageStub } from './stage-stubs';
import { formatSuspendedReason, StageWatchdog } from './suspend-watch';
import { withSuspendRetry } from './spawn-stage';
import type { StageResult } from './types';
import { rollupStageGroups } from '../lib/suite-status';

function clock(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

test('defaults: preflight 2 min and dependencies 3 min, overridable from config', () => {
  assert.equal(STAGE_TIMEOUT_MS.preflight, 2 * 60_000);
  assert.equal(STAGE_TIMEOUT_MS.dependencies, 3 * 60_000);
  // qa.config.json lists the same values under orchestrator.timeouts (minutes).
  assert.equal(timeoutMsForStageKey('preflight', {}), 2 * 60_000);
  assert.equal(timeoutMsForStageKey('dependencies', {}), 3 * 60_000);
});

test('watchdog: normal ticks accumulate no suspension and time out on active time', () => {
  const c = clock();
  const dog = new StageWatchdog({ timeoutMs: 5_000, suspendGapMs: 60_000, now: c.now });
  for (let i = 0; i < 4; i += 1) {
    c.advance(1_000);
    assert.equal(dog.tick().suspended, false);
  }
  c.advance(1_000);
  assert.equal(dog.tick().timedOut, true);
});

test('watchdog: a long silent gap is a suspension, is excluded from active time and does not time the stage out', () => {
  const c = clock();
  const dog = new StageWatchdog({ timeoutMs: 120_000, suspendGapMs: 60_000, now: c.now });
  c.advance(1_000);
  dog.tick();
  c.advance(13 * 60 * 60 * 1000); // the laptop slept for 13 hours
  const state = dog.tick();
  assert.equal(state.suspended, true);
  assert.ok(state.suspendedMs > 12 * 60 * 60 * 1000);
  assert.ok(state.activeMs < 5_000);
  assert.equal(state.timedOut, false);
  assert.match(formatSuspendedReason(state), /^SUSPENDED — the machine was suspended for about \d+ minute/);
});

test('watchdog: an idle but awake stage (waiting on the network) is never flagged', () => {
  const c = clock();
  const dog = new StageWatchdog({ timeoutMs: 600_000, suspendGapMs: 60_000, now: c.now });
  for (let i = 0; i < 300; i += 1) {
    c.advance(1_000);
    dog.tick();
  }
  assert.equal(dog.snapshot().suspended, false);
});

const result = (status: StageResult['status'], extra: Partial<StageResult> = {}): StageResult => ({
  id: 1,
  key: 'preflight',
  name: 'Preflight / environment',
  status,
  exitCode: null,
  startedAt: new Date(1_000).toISOString(),
  finishedAt: new Date(2_000).toISOString(),
  completedAt: new Date(2_000).toISOString(),
  durationMs: 1_000,
  ...extra,
});

test('a SUSPENDED stage is retried once; a clean retry replaces it and records why', async () => {
  let runs = 0;
  const final = await withSuspendRetry(async () => {
    runs += 1;
    return runs === 1 ? result('SUSPENDED', { reason: 'SUSPENDED — slept' }) : result('PASS');
  }, true);
  assert.equal(runs, 2);
  assert.equal(final.status, 'PASS');
  assert.match(final.reason ?? '', /Retried once because the machine was suspended/);
});

test('a second suspension stays SUSPENDED; retry off or a non-suspended stage runs once', async () => {
  let runs = 0;
  const again = await withSuspendRetry(async () => {
    runs += 1;
    return result('SUSPENDED', { reason: 'SUSPENDED — slept' });
  }, true);
  assert.equal(runs, 2);
  assert.equal(again.status, 'SUSPENDED');
  assert.match(again.reason ?? '', /suspended again/);

  let single = 0;
  await withSuspendRetry(async () => {
    single += 1;
    return result('SUSPENDED');
  }, false);
  assert.equal(single, 1);
  await withSuspendRetry(async () => {
    single += 1;
    return result('FAIL');
  }, true);
  assert.equal(single, 2);
});

test('SUSPENDED is never counted as passed or failed', () => {
  const groups = rollupStageGroups([{ name: 'Preflight', status: 'SUSPENDED' }]);
  assert.deepEqual(groups, { passed: [], failed: [], notExecuted: ['Preflight'] });
});

test('timeout stub: written to the stage-stubs folder and to a missing primary summary', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stub-'));
  const primary = path.join(dir, 'visual', 'summary.json');
  const written = writeStageStub(result('NOT_RUN', { key: 'visual', name: 'Visual testing', reason: 'ENV_ISSUE — timed out' }), {
    reportsRoot: dir,
    primaryPath: primary,
  });
  const stub = JSON.parse(fs.readFileSync(written.stubPath, 'utf8'));
  assert.equal(stub.stub, true);
  assert.equal(stub.status, 'NOT_RUN');
  assert.ok(fs.existsSync(primary));
  assert.equal(buildStageStub(result('NOT_RUN')).schema, 'stage-stub/v1');
});

test('a stale primary summary is moved aside, never deleted; a fresh one is left alone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stub-'));
  const primary = path.join(dir, 'security', 'summary.json');
  fs.mkdirSync(path.dirname(primary), { recursive: true });
  fs.writeFileSync(primary, '{"old":true}');
  const old = new Date(Date.now() - 3_600_000);
  fs.utimesSync(primary, old, old);
  const started = new Date(Date.now() - 60_000).toISOString();
  writeStageStub(result('NOT_RUN', { key: 'security', startedAt: started }), { reportsRoot: dir, primaryPath: primary });
  const files = fs.readdirSync(path.dirname(primary));
  assert.equal(files.some((f) => f.startsWith('summary.stale-')), true);
  assert.equal(JSON.parse(fs.readFileSync(primary, 'utf8')).stub, true);

  const fresh = path.join(dir, 'seo', 'summary.json');
  fs.mkdirSync(path.dirname(fresh), { recursive: true });
  fs.writeFileSync(fresh, '{"fresh":true}');
  writeStageStub(result('NOT_RUN', { key: 'seo', startedAt: new Date(Date.now() - 60_000).toISOString() }), {
    reportsRoot: dir,
    primaryPath: fresh,
  });
  assert.equal(JSON.parse(fs.readFileSync(fresh, 'utf8')).fresh, true);
});

test('the partial-summary note names each missing stage and its reason', () => {
  const stages = [
    { key: 'a', name: 'Stage A' },
    { key: 'b', name: 'Retesting where appropriate' },
  ];
  const staleness = detectOrchestratorStaleness({
    original: { generatedAt: '2026-10-21T00:00:00Z', stages: [{ key: 'a' }] as never },
    expectedStageCount: 2,
    newestSuiteArtifactAt: null,
    expectedStages: stages,
    missingReason: () => 'NOT_EXECUTED (retest disabled)',
  });
  assert.equal(staleness.partial, true);
  assert.deepEqual(staleness.missingStages.map((row) => row.name), ['Retesting where appropriate']);
  assert.match(staleness.note, /1 of 2 stages recorded/);
  assert.match(staleness.note, /Missing stage: Retesting where appropriate — reason: NOT_EXECUTED \(retest disabled\)\./);
});
