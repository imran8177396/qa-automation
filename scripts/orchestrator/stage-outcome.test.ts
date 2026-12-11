import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  countsFromEngineSummary,
  resolveStageOutcome,
} from './stage-outcome';

/** Temp reports root; tests never write into the project reports/ folder. */
function withReportsRoot(run: (root: string, write: (relative: string, body: string) => void) => void): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-stage-outcome-'));
  const write = (relative: string, body: string) => {
    const filePath = path.join(root, relative);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, body);
  };
  try {
    run(root, write);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

describe('countsFromEngineSummary', () => {
  it('does not treat NOT_TESTED / REQUIRES_CONFIGURATION-only tallies as PASS counts', () => {
    const counts = countsFromEngineSummary({
      passCount: 0,
      failCount: 0,
      notTestedCount: 3,
      requiresConfigurationCount: 2,
      blockedCount: 1,
      skippedCount: 1,
    });
    assert.equal(counts.executedCount, 0);
    assert.equal(counts.passedCount, 0);
    assert.equal(counts.failedCount, 0);
  });

  it('keeps FAIL and PASS rows as executed', () => {
    const failOnly = countsFromEngineSummary({ passCount: 0, failCount: 2 });
    assert.equal(failOnly.executedCount, 2);
    assert.equal(failOnly.failedCount, 2);
    assert.equal(failOnly.passedCount, 0);

    const passOnly = countsFromEngineSummary({ passCount: 4, failCount: 0 });
    assert.equal(passOnly.executedCount, 4);
    assert.equal(passOnly.passedCount, 4);
    assert.equal(passOnly.failedCount, 0);
  });
});

describe('resolveStageOutcome', () => {
  it('keeps INVALID when the process could not launch', () => {
    const outcome = resolveStageOutcome({
      key: 'e2e',
      processStatus: 'INVALID',
      processFailed: true,
    });
    assert.equal(outcome.status, 'INVALID');
  });

  it('records Allure generate failure as BLOCKED not PASS', () => {
    const outcome = resolveStageOutcome({
      key: 'allure',
      processStatus: 'FAIL',
      processFailed: true,
    });
    assert.notEqual(outcome.status, 'PASS');
    assert.ok(outcome.status === 'BLOCKED' || outcome.status === 'NOT_EXECUTED' || outcome.status === 'FAIL');
  });

  it('does not treat a skipped stage as PASS', () => {
    const outcome = resolveStageOutcome({
      key: 'visual',
      processStatus: 'NOT_EXECUTED',
      processFailed: false,
    });
    assert.equal(outcome.status, 'NOT_EXECUTED');
  });

  it('does not roll remaining retest FAILs up as PASS', () => {
    const outcome = resolveStageOutcome({
      key: 'retest',
      processStatus: 'PASS',
      processFailed: false,
    });
    if ((outcome.executedCount ?? 0) === 0) {
      assert.equal(outcome.status, 'NOT_EXECUTED');
      assert.equal(outcome.executedCount, 0);
      return;
    }
    assert.notEqual(outcome.status, 'PASS');
  });

  it('opt-in smoke without summary is NOT_EXECUTED, not PASS', () => {
    withReportsRoot((reportsRoot) => {
      const outcome = resolveStageOutcome({
        key: 'smoke',
        processStatus: 'PASS',
        processFailed: false,
        reportsRoot,
      });
      assert.equal(outcome.status, 'NOT_EXECUTED');
      assert.notEqual(outcome.status, 'PASS');
    });
  });

  it('propagates Postman summary REQUIRES_CONFIGURATION even when the process exited non-zero', () => {
    withReportsRoot((reportsRoot, write) => {
      write(
        'postman/summary.json',
        JSON.stringify({
          status: 'REQUIRES_CONFIGURATION',
          note: 'REQUIRES_CONFIGURATION: no documented API URL (set QA_API_URL or qa.config.json urls.api).',
          passed: false,
        })
      );
      const outcome = resolveStageOutcome({
        key: 'api',
        processStatus: 'FAIL',
        processFailed: true,
        reportsRoot,
      });
      assert.equal(outcome.status, 'REQUIRES_CONFIGURATION');
      assert.notEqual(outcome.status, 'FAIL');
      assert.notEqual(outcome.status, 'PASS');
      assert.notEqual(outcome.status, 'NOT_EXECUTED');
      assert.match(outcome.reason ?? '', /no documented API URL/i);
    });
  });

  it('keeps a genuine Postman FAIL when summary status is FAIL', () => {
    withReportsRoot((reportsRoot, write) => {
      write('postman/summary.json', JSON.stringify({ status: 'FAIL', passed: false }));
      write(
        'postman/report.json',
        JSON.stringify({
          run: { summary: { tests: { executed: 4, failed: 2, passed: 2 } } },
        })
      );
      const outcome = resolveStageOutcome({
        key: 'api',
        processStatus: 'FAIL',
        processFailed: true,
        reportsRoot,
      });
      assert.equal(outcome.status, 'PARTIAL');
      assert.notEqual(outcome.status, 'REQUIRES_CONFIGURATION');
      assert.notEqual(outcome.status, 'PASS');
    });
  });

  it('opt-in smoke NOT_TESTED-only summary is not PASS; FAIL stays FAIL; PASS stays PASS', () => {
    withReportsRoot((reportsRoot, write) => {
      write(
        'smoke/summary.json',
        JSON.stringify({
          passCount: 0,
          failCount: 0,
          notTestedCount: 4,
          requiresConfigurationCount: 1,
          blockedCount: 0,
          skippedCount: 0,
        })
      );
      const gated = resolveStageOutcome({
        key: 'smoke',
        processStatus: 'PASS',
        processFailed: false,
        reportsRoot,
      });
      assert.notEqual(gated.status, 'PASS');
      assert.ok(gated.status === 'NOT_EXECUTED' || gated.status === 'BLOCKED');

      write('smoke/summary.json', JSON.stringify({ passCount: 0, failCount: 2, notTestedCount: 1 }));
      const failed = resolveStageOutcome({
        key: 'smoke',
        processStatus: 'PASS',
        processFailed: false,
        reportsRoot,
      });
      assert.equal(failed.status, 'FAIL');

      write('smoke/summary.json', JSON.stringify({ passCount: 3, failCount: 0, notTestedCount: 1 }));
      const passed = resolveStageOutcome({
        key: 'smoke',
        processStatus: 'PASS',
        processFailed: false,
        reportsRoot,
      });
      assert.equal(passed.status, 'PASS');
    });
  });

  it('security stage counts FAIL findings so the stage is not PASS', () => {
    withReportsRoot((reportsRoot, write) => {
      write(
        'security/summary.json',
        JSON.stringify({
          pagesAnalyzed: 2,
          passCount: 1,
          failCount: 3,
          findings: [{ status: 'FAIL' }, { status: 'FAIL' }, { status: 'FAIL' }, { status: 'PASS' }],
        })
      );
      const outcome = resolveStageOutcome({
        key: 'security',
        processStatus: 'PASS',
        processFailed: false,
        reportsRoot,
      });
      assert.equal(outcome.status, 'PARTIAL');
      assert.notEqual(outcome.status, 'PASS');
    });
  });

  it('reads every artifact from reportsRoot, not the project reports/ folder', () => {
    withReportsRoot((reportsRoot, write) => {
      write('security/summary.json', JSON.stringify({ passCount: 2, failCount: 0 }));
      const outcome = resolveStageOutcome({
        key: 'security',
        processStatus: 'PASS',
        processFailed: false,
        reportsRoot,
      });
      assert.equal(outcome.status, 'PASS');
      assert.equal(outcome.executedCount, 2);
    });
  });
});
