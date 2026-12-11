import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { writePerformanceStageSummary } from './write-stage-summary';

function tempPaths() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-stage-'));
  return {
    dir,
    paths: {
      uiSummary: path.join(dir, 'performance', 'summary.json'),
      jmeterSummary: path.join(dir, 'jmeter', 'summary.json'),
      lighthouseSummary: path.join(dir, 'lighthouse', 'summary.json'),
      stageSummary: path.join(dir, 'performance', 'stage.json'),
    },
  };
}

function writeJmeterSummary(filePath: string, summary: object): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(summary), 'utf8');
}

describe('writePerformanceStageSummary', () => {
  it('copies jmeter status and targetSource=website from summary.json', () => {
    const { dir, paths } = tempPaths();
    try {
      writeJmeterSummary(paths.jmeterSummary, {
        ranAt: '2026-09-30T13:18:03.677Z',
        profile: 'liveness',
        status: 'RECORDED',
        heavy: false,
        authorized: true,
        skipped: false,
        skipReason: null,
        blocked: false,
        blockReason: null,
        targetSource: 'website',
        jmeterAvailable: true,
        target: 'https://www.example.test/',
        host: 'www.example.test',
        method: 'GET',
        path: '/',
        plan: 'reports/jmeter/website-liveness.jmx',
        threads: 1,
        rampUpSeconds: 1,
        loopCount: 1,
        durationSeconds: null,
        metrics: null,
        samples: [],
        thresholds: { status: 'RECORDED', defined: false, note: 'n/a', comparisons: [] },
      });
      const stage = writePerformanceStageSummary({
        command: 'unit-test',
        authorizeHeavy: false,
        profile: 'liveness',
        paths,
      });
      assert.equal(stage.jmeter.status, 'RECORDED');
      assert.equal(stage.jmeter.targetSource, 'website');
      assert.match(stage.jmeter.note ?? '', /website under test/i);
      assert.match(stage.jmeter.note ?? '', /RECORDED, not PASS/);
      assert.doesNotMatch(stage.jmeter.note ?? '', /\bstatus PASS\b/);
      assert.notEqual(stage.jmeter.status, 'PASS');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('omits website note when targetSource is api', () => {
    const { dir, paths } = tempPaths();
    try {
      writeJmeterSummary(paths.jmeterSummary, {
        ranAt: '2026-09-30T13:18:03.677Z',
        profile: 'liveness',
        status: 'RECORDED',
        heavy: false,
        authorized: true,
        skipped: false,
        skipReason: null,
        blocked: false,
        blockReason: null,
        targetSource: 'api',
        jmeterAvailable: true,
        target: 'https://api.example.test/posts',
        host: 'api.example.test',
        method: 'GET',
        path: '/posts',
        plan: 'tests/performance/load-test.jmx',
        threads: 1,
        rampUpSeconds: 1,
        loopCount: 1,
        durationSeconds: null,
        metrics: null,
        samples: [],
        thresholds: { status: 'RECORDED', defined: false, note: 'n/a', comparisons: [] },
      });
      const stage = writePerformanceStageSummary({ command: 'unit-test', profile: 'liveness', paths });
      assert.equal(stage.jmeter.targetSource, 'api');
      assert.equal(stage.jmeter.note, undefined);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
