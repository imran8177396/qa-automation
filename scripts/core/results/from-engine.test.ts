import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TestResult } from '../engine-contract';
import type { ArtifactRef } from '../../lib/artifacts';
import { canonicalAttemptsFromEngineResults } from './from-engine';
import { applyFailureClassifications } from './from-failures';
import { assertionRanFromError, buildCanonicalAttempt } from './identity';
import type { ClassifiedFailure } from '../../failures/types';

function artifact(partial: Partial<ArtifactRef> & Pick<ArtifactRef, 'relativePath' | 'written' | 'source'>): ArtifactRef {
  return {
    kind: 'screenshot',
    runId: 'run-1',
    testId: 'item-1',
    fileName: 'shot.png',
    byteLength: 12,
    sha256: null,
    masked: true,
    ...partial,
  };
}

function result(partial: Partial<TestResult> & Pick<TestResult, 'id' | 'name' | 'status'>): TestResult {
  return {
    testType: 'seo',
    category: 'quality',
    ...partial,
  };
}

function classified(partial: Pick<ClassifiedFailure, 'title' | 'classification' | 'ownerClassification'> & Partial<ClassifiedFailure>): ClassifiedFailure {
  return {
    id: 'fail-1',
    testId: 'item-1',
    source: 'engine',
    ruleFired: 'ERROR_TEXT_ASSERTION',
    evidenceExcerpt: 'Expected 1 to equal 2',
    confidence: 'high',
    rationale: 'fixture',
    originalStatus: 'FAIL',
    evidence: {
      id: 'ev-1',
      source: 'engine',
      title: partial.title,
      testId: 'item-1',
      specFile: 'engine.ts',
      projectName: 'chromium',
      errorMessage: 'Expected 1 to equal 2',
      stackTrace: 'Error: Expected 1 to equal 2',
      durationMs: 20,
      retryCount: 0,
      attemptStatuses: ['failed'],
      screenshotPath: 'shot.png',
      screenshotPresent: true,
      tracePath: null,
      videoPath: null,
    },
    ...partial,
  };
}

describe('engine result normalization', () => {
  it('preserves historical FAIL and does not invent FAILED_PRODUCT when an assertion never ran', () => {
    const attempts = canonicalAttemptsFromEngineResults(
      [
        result({
          id: 'item-missing-evidence',
          name: 'title tag present',
          status: 'FAIL',
          error: { message: 'crash before assertion' },
        }),
      ],
      { runId: 'run-1', targetUrl: 'https://example.test/' }
    );
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0]?.sourceStatus, 'FAIL');
    assert.equal(attempts[0]?.canonicalStatus, 'NEEDS_REVIEW');
    assert.equal(attempts[0]?.evidencePresent, true);
    assert.equal(attempts[0]?.assertionRan, false);
  });

  it('treats undeclared artifact pointers as missing evidence', () => {
    const attempts = canonicalAttemptsFromEngineResults(
      [
        result({
          id: 'item-pointer-only',
          name: 'pointer only',
          status: 'FAIL',
          assertion: { expected: 'ok', actual: 'bad' },
          evidence: {
            artifacts: [artifact({ relativePath: 'reports/evidence/shot.png', written: false, source: 'registry' })],
          },
        }),
      ],
      { runId: 'run-1', targetUrl: 'https://example.test/' }
    );
    assert.equal(attempts[0]?.evidencePresent, false);
    assert.equal(attempts[0]?.canonicalStatus, 'NEEDS_REVIEW');
    assert.match(attempts[0]?.mappingReason ?? '', /evidence was missing/i);
  });

  it('normalizes PASS with stable identifiers and does not rewrite sourceStatus', () => {
    const attempts = canonicalAttemptsFromEngineResults(
      [
        result({
          id: 'item-pass',
          name: 'home loads',
          status: 'PASS',
          durationMs: 40,
          target: 'https://example.test/',
          metadata: { browser: 'chromium', viewport: '1280x720' },
        }),
      ],
      { projectId: 'default', environmentId: 'development', runId: 'run-1', targetUrl: 'https://example.test/' }
    );
    const row = attempts[0];
    assert.ok(row);
    assert.equal(row.sourceStatus, 'PASS');
    assert.equal(row.canonicalStatus, 'PASSED');
    assert.equal(row.runId, 'run-1');
    assert.equal(row.projectId, 'default');
    assert.equal(row.environmentId, 'development');
    assert.equal(row.browser, 'chromium');
    assert.equal(row.viewport, '1280x720');
    assert.match(row.testCaseId, /^TC-/);
    assert.equal(row.attemptId, `run-1::${row.testCaseId}::a0`);
  });

  it('does not treat browser-closed errors as an assertion that ran', () => {
    assert.equal(
      assertionRanFromError({
        sourceStatus: 'FAIL',
        errorMessage: 'browser has been closed',
      }),
      false
    );
    const attempt = buildCanonicalAttempt({
      runId: 'run-1',
      testCaseId: 'TC-infra',
      module: 'ui',
      testCategory: 'e2e',
      sourceStatus: 'FAIL',
      errorMessage: 'Target closed',
      evidence: [{ kind: 'log', path: 'log.txt', available: true }],
    });
    assert.equal(attempt.assertionRan, false);
    assert.equal(attempt.canonicalStatus, 'NEEDS_REVIEW');
  });
});

describe('failure classification remapping', () => {
  it('remaps a matched FAIL to FAILED_PRODUCT without changing sourceStatus', () => {
    const [original] = canonicalAttemptsFromEngineResults(
      [
        result({
          id: 'item-assert',
          name: 'price visible',
          status: 'FAIL',
          assertion: { expected: '9.99', actual: '10.00' },
          error: { message: 'Expected 9.99 Received 10.00', stack: 'Error: Expected' },
          evidence: { screenshot: 'shot.png' },
        }),
      ],
      { runId: 'run-1', targetUrl: 'https://example.test/' }
    );
    assert.equal(original?.canonicalStatus, 'NEEDS_REVIEW');
    const remapped = applyFailureClassifications(
      [original!],
      [classified({ title: 'price visible', classification: 'ASSERTION_FAILURE', ownerClassification: 'APPLICATION' })]
    );
    assert.equal(remapped[0]?.sourceStatus, 'FAIL');
    assert.equal(remapped[0]?.canonicalStatus, 'FAILED_PRODUCT');
    assert.equal(remapped[0]?.failureCategory, 'PRODUCT');
  });

  it('leaves unmatched FAIL attempts as NEEDS_REVIEW', () => {
    const [original] = canonicalAttemptsFromEngineResults(
      [
        result({
          id: 'item-unmatched',
          name: 'other check',
          status: 'FAIL',
          assertion: { expected: 'a', actual: 'b' },
          error: { message: 'Expected a Received b' },
          evidence: { log: 'log.txt' },
        }),
      ],
      { runId: 'run-1' }
    );
    const remapped = applyFailureClassifications(
      [original!],
      [classified({ title: 'different title', classification: 'ASSERTION_FAILURE', ownerClassification: 'APPLICATION' })]
    );
    assert.equal(remapped[0]?.canonicalStatus, 'NEEDS_REVIEW');
  });

  function failingAttempt(module: string) {
    return buildCanonicalAttempt({
      runId: 'run-1',
      testCaseId: `TC-${module}-noopener`,
      module,
      testCategory: module,
      sourceTitle: 'external links use noopener',
      browser: 'firefox',
      sourceStatus: 'FAIL',
      errorMessage: 'rel must include noopener',
      evidence: [{ kind: 'screenshot', path: 'shot.png', available: true }],
      assertionRan: true,
    });
  }

  const sharedTitleRows = (): ClassifiedFailure[] => [
    classified({
      id: 'E2E-0001',
      source: 'e2e',
      title: 'external links use noopener',
      classification: 'ELEMENT_TIMEOUT',
      ownerClassification: 'AUTOMATION',
      evidence: { ...classified({ title: 'x', classification: 'UNKNOWN', ownerClassification: 'UNKNOWN' }).evidence, source: 'e2e', projectName: 'firefox' },
    }),
    classified({
      id: 'CROSS-BROWSER-0001',
      source: 'cross-browser',
      title: 'external links use noopener',
      classification: 'ASSERTION_FAILURE',
      ownerClassification: 'APPLICATION',
      evidence: { ...classified({ title: 'x', classification: 'UNKNOWN', ownerClassification: 'UNKNOWN' }).evidence, source: 'cross-browser', projectName: 'firefox' },
    }),
  ];

  it('prefers the failure row from the attempt’s own suite when titles and browsers are shared', () => {
    const [crossBrowser, e2e] = applyFailureClassifications(
      [failingAttempt('cross-browser'), failingAttempt('e2e')],
      sharedTitleRows()
    );
    assert.equal(crossBrowser?.canonicalStatus, 'FAILED_PRODUCT');
    assert.equal(crossBrowser?.failureCategory, 'PRODUCT');
    assert.equal(e2e?.canonicalStatus, 'ERROR_AUTOMATION');
    assert.equal(e2e?.failureCategory, 'AUTOMATION');
  });

  it('falls back to the first matching row when no row comes from the attempt’s suite', () => {
    const [regression] = applyFailureClassifications([failingAttempt('regression')], sharedTitleRows());
    assert.equal(regression?.failureCategory, 'AUTOMATION');
    assert.equal(regression?.canonicalStatus, 'ERROR_AUTOMATION');
  });
});
