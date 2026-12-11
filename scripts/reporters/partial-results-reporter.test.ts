import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { FullConfig, TestCase, TestResult } from '@playwright/test/reporter';
import { PATHS } from '../lib/paths';
import { collectExecutedEngineStats, loadPlaywrightJsonReport, parseFailedExecutions } from '../lib/playwright-results';
import { PLAYWRIGHT_SUITE_OUTPUT_PATHS, playwrightPartialReporterConfig, playwrightSuitePartialResultsPath } from '../lib/playwright-suites';
import { promotePartialResults } from '../orchestrator/salvage-partial-results';
import { readStageExecutedCounts } from '../orchestrator/stage-outcome';
import PartialResultsReporter, { buildPartialReport } from './partial-results-reporter';

const ROOT = path.resolve('some', 'root');

const fakeTest = (id: string, title: string, project: string, outcome: 'expected' | 'unexpected' | 'flaky' | 'skipped'): TestCase =>
  ({
    id,
    title,
    outcome: () => outcome,
    annotations: [],
    location: { file: path.join(ROOT, 'tests', 'e2e', 'a.spec.ts'), line: 1, column: 1 },
    parent: { project: () => ({ name: project }) },
  }) as unknown as TestCase;

const fakeResult = (status: string, message?: string): TestResult =>
  ({
    status,
    duration: 12,
    startTime: new Date('2026-01-01T00:00:00Z'),
    retry: 0,
    error: message ? { message, stack: `${message}\n  at a.spec.ts:1:1` } : undefined,
    errors: message ? [{ message }] : [],
    attachments: [{ name: 'screenshot', contentType: 'image/png', path: 'x.png' }],
  }) as unknown as TestResult;

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'qa-partial-'));
}

test('the partial report is read correctly by the real report readers', () => {
  const dir = tmp();
  try {
    const report = buildPartialReport({
      rootDir: ROOT,
      projects: ['chromium', 'firefox'],
      recorded: [
        { test: fakeTest('1', 'home loads', 'chromium', 'expected'), results: [fakeResult('passed')] },
        { test: fakeTest('2', 'home loads', 'firefox', 'unexpected'), results: [fakeResult('failed', 'expected 1 to be 2')] },
      ],
      startedAt: new Date('2026-01-01T00:00:00Z'),
      now: new Date('2026-01-01T00:01:00Z'),
      partial: true,
    });
    const file = path.join(dir, 'results.json');
    fs.writeFileSync(file, JSON.stringify(report));

    const loaded = loadPlaywrightJsonReport(file);
    assert.equal(loaded?.stats?.expected, 1);
    assert.equal(loaded?.stats?.unexpected, 1);
    assert.equal(loaded?.stats?.duration, 60_000);
    assert.equal(loaded?.suites?.[0]?.file, 'tests/e2e/a.spec.ts');

    const failed = parseFailedExecutions(loaded, 'e2e', file);
    assert.equal(failed.executions.length, 1);
    assert.equal(failed.executions[0]?.projectName, 'firefox');
    assert.equal(failed.executions[0]?.title, 'home loads');
    assert.match(failed.executions[0]?.errorMessage ?? '', /expected 1 to be 2/);
    assert.equal(failed.executions[0]?.screenshotPath.endsWith('x.png'), true);

    const engines = collectExecutedEngineStats(loaded);
    assert.deepEqual(engines.get('chromium'), { total: 1, passed: 1, failed: 0, skipped: 0 });
    assert.deepEqual(engines.get('firefox'), { total: 1, passed: 0, failed: 1, skipped: 0 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the reporter flushes while the run is in progress and marks the final file complete', () => {
  const dir = tmp();
  try {
    const output = path.join(dir, 'results.partial.json');
    const reporter = new PartialResultsReporter({ outputFile: output, flushEveryTests: 2, flushEveryMs: 3_600_000 });
    reporter.onBegin({ rootDir: ROOT, projects: [{ name: 'chromium' }] } as unknown as FullConfig);
    reporter.onTestEnd(fakeTest('1', 'a', 'chromium', 'expected'), fakeResult('passed'));
    assert.equal(fs.existsSync(output), false);
    reporter.onTestEnd(fakeTest('2', 'b', 'chromium', 'expected'), fakeResult('passed'));
    const midRun = JSON.parse(fs.readFileSync(output, 'utf8')) as { partial: boolean; stats: { expected: number } };
    assert.equal(midRun.partial, true);
    assert.equal(midRun.stats.expected, 2);
    reporter.onTestEnd(fakeTest('3', 'c', 'chromium', 'unexpected'), fakeResult('failed', 'boom'));
    reporter.onEnd();
    const final = JSON.parse(fs.readFileSync(output, 'utf8')) as { partial: boolean; stats: { expected: number; unexpected: number } };
    assert.equal(final.partial, false);
    assert.deepEqual([final.stats.expected, final.stats.unexpected], [2, 1]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function writeAt(file: string, body: string, when: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  fs.utimesSync(file, new Date(when), new Date(when));
}

const partialBody = JSON.stringify({
  partial: true,
  suites: [],
  stats: { expected: 3, unexpected: 2, skipped: 0, flaky: 0 },
});

test('a timed-out stage keeps its partial results as a results.json marked partial, which the stage counters then read', () => {
  const root = tmp();
  try {
    const started = Date.now() - 60_000;
    const resultsPath = path.join(root, path.relative(PATHS.reports.root, PLAYWRIGHT_SUITE_OUTPUT_PATHS.e2e));
    const partialPath = path.join(path.dirname(resultsPath), 'results.partial.json');
    writeAt(partialPath, partialBody, Date.now() - 1_000);

    assert.equal(promotePartialResults({ partialPath, resultsPath, startedAtMs: started }), 5);
    const promoted = JSON.parse(fs.readFileSync(resultsPath, 'utf8')) as { partial: boolean };
    assert.equal(promoted.partial, true);

    const counts = readStageExecutedCounts('e2e', root);
    assert.equal(counts?.executedCount, 5);
    assert.equal(counts?.failedCount, 2);
    assert.equal(counts?.passedCount, 3);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('nothing is promoted when the final results already exist, the partial file is stale, or no test finished', () => {
  const dir = tmp();
  try {
    const started = Date.now() - 60_000;
    const resultsPath = path.join(dir, 'results.json');
    const partialPath = path.join(dir, 'results.partial.json');

    writeAt(partialPath, partialBody, started - 3_600_000);
    assert.equal(promotePartialResults({ partialPath, resultsPath, startedAtMs: started }), null);
    assert.equal(fs.existsSync(resultsPath), false);

    writeAt(partialPath, partialBody, Date.now() - 1_000);
    writeAt(resultsPath, '{"stats":{"expected":9}}', Date.now() - 500);
    assert.equal(promotePartialResults({ partialPath, resultsPath, startedAtMs: started }), null);
    assert.equal(fs.readFileSync(resultsPath, 'utf8'), '{"stats":{"expected":9}}');

    fs.rmSync(resultsPath);
    writeAt(partialPath, JSON.stringify({ stats: { expected: 0, unexpected: 0 } }), Date.now() - 1_000);
    assert.equal(promotePartialResults({ partialPath, resultsPath, startedAtMs: started }), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the configured partial file lands in the suite folder even when rootDir is the test directory', () => {
  const dir = tmp();
  try {
    for (const suite of ['e2e', 'generated-check'] as const) {
      const configured = playwrightPartialReporterConfig(suite).outputFile;
      const reporter = new PartialResultsReporter({ outputFile: configured });
      reporter.onBegin({ rootDir: path.join(dir, 'tests', 'e2e'), projects: [] } as unknown as FullConfig);
      assert.equal(path.resolve((reporter as unknown as { outputFile: string }).outputFile), path.resolve(playwrightSuitePartialResultsPath(suite)));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
