import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyFailure, summarizeByClass } from './classify';
import { buildFailureAnalysisSummary } from './report';
import type { FailureEvidence } from './types';

function evidence(id: string, errorMessage: string): FailureEvidence {
  return {
    id,
    source: 'visual',
    title: id,
    testId: `pages.spec.ts::${id} layout is consistent::chromium`,
    specFile: 'pages.spec.ts',
    projectName: 'chromium',
    errorMessage,
    stackTrace: 'n/a',
    durationMs: 100,
    retryCount: 0,
    attemptStatuses: ['failed'],
    screenshotPath: null,
    screenshotPresent: false,
    tracePath: null,
    videoPath: null,
  } as FailureEvidence;
}

const MISSING = "Error: A snapshot doesn't exist at D:/x/visual-baselines/win32/chromium/home-full.png.\nexpect(received).toHaveScreenshot";
const REAL = 'Error: expect(received).toBe(expected)\nExpected: true\nReceived: false';

describe('BASELINE_MISSING classification', () => {
  it('classifies a missing snapshot as BASELINE_MISSING, not ASSERTION_FAILURE', () => {
    const row = classifyFailure(evidence('home', MISSING), { requireMissingBaseline: false });
    assert.equal(row.classification, 'BASELINE_MISSING');
    assert.equal(row.ruleFired, 'ERROR_TEXT_BASELINE_MISSING');
  });

  it('keeps ASSERTION_FAILURE when visual.requireMissingBaseline is true', () => {
    const row = classifyFailure(evidence('home', MISSING), { requireMissingBaseline: true });
    assert.equal(row.classification, 'ASSERTION_FAILURE');
  });

  it('a real assertion failure is unaffected', () => {
    assert.equal(classifyFailure(evidence('x', REAL), { requireMissingBaseline: false }).classification, 'ASSERTION_FAILURE');
  });

  it('summary keeps totalFailures and adds a headline that excludes baselines', () => {
    const summary = buildFailureAnalysisSummary([evidence('a', MISSING), evidence('b', MISSING), evidence('c', REAL)]);
    assert.equal(summary.totalFailures, 3);
    assert.equal(summary.baselineMissingCount, 2);
    assert.equal(summary.headlineFailures, 1);
    assert.equal(summary.byClass.ASSERTION_FAILURE, 1);
    assert.equal(summary.byClass.BASELINE_MISSING, 2);
    assert.equal(summarizeByClass(summary.failures).BASELINE_MISSING, 2);
  });
});
