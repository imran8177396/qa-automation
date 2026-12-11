import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classifyFailure } from './classify';
import { classifyExecutionFailure } from './execution-category';
import { NOT_AVAILABLE } from '../lib/suite-origin';
import type { FailureEvidence } from './types';

function evidence(partial: Partial<FailureEvidence>): FailureEvidence {
  return {
    id: 'PW-lifecycle',
    source: 'e2e',
    title: 'page load',
    testId: 'tests/e2e/static-pages.spec.ts::home::webkit',
    specFile: 'tests/e2e/static-pages.spec.ts',
    projectName: 'webkit',
    errorMessage: NOT_AVAILABLE,
    stackTrace: NOT_AVAILABLE,
    durationMs: 1200,
    retryCount: 0,
    attemptStatuses: ['failed'],
    screenshotPath: null,
    screenshotPresent: false,
    tracePath: null,
    videoPath: null,
    ...partial,
  };
}

describe('execution failure categories', () => {
  it('classifies a DNS failure as a retryable network failure, not an assertion mismatch', () => {
    const row = classifyExecutionFailure({
      errorMessage: 'Error: page.goto: Could not resolve hostname',
      stackTrace: 'at ResponsivePage.open (pages/ResponsivePage.ts:80:5)\nawait expect(page).toHaveURL(target)',
    });
    assert.equal(row.category, 'NETWORK_OR_DEPENDENCY');
    assert.equal(row.timeoutOperation, 'page.goto');
    assert.equal(row.retryable, true);
  });

  it('classifies browserContext.newPage closure as browser lifecycle, not a product defect', () => {
    const row = classifyFailure(
      evidence({
        errorMessage: 'browserContext.newPage: Target page, context or browser has been closed',
        durationMs: 40,
      })
    );
    assert.equal(row.executionCategory, 'BROWSER_LIFECYCLE');
    assert.equal(row.timeoutOperation, 'browserContext.newPage');
    assert.equal(row.ownerClassification, 'BROWSER');
    assert.notEqual(row.ownerClassification, 'APPLICATION');
    assert.equal(row.retryableInfrastructure, true);
  });

  it('keeps a navigation timeout as a timeout when teardown text is appended', () => {
    const row = classifyFailure(
      evidence({
        errorMessage:
          'page.goto: Timeout 35000ms exceeded. waiting for navigation until "domcontentloaded"\nTearing down "context" exceeded the test timeout of 60000ms.',
        durationMs: 35_200,
        screenshotPath: null,
        screenshotPresent: false,
      })
    );
    assert.equal(row.executionCategory, 'TIMEOUT');
    assert.equal(row.timeoutOperation, 'page.goto');
    assert.equal(row.ownerClassification, 'ENVIRONMENT');
    assert.notEqual(row.ownerClassification, 'APPLICATION');
    assert.notEqual(row.ownerClassification, 'BROWSER');
  });

  it('classifies a locator timeout as a script defect', () => {
    const category = classifyExecutionFailure({
      errorMessage: 'locator.click: Timeout 15000ms exceeded. waiting for locator("button.submit")',
    });
    assert.equal(category.category, 'TIMEOUT');
    assert.equal(category.timeoutOperation, 'locator');
  });

  it('classifies launch failure and missing configuration separately', () => {
    assert.equal(
      classifyExecutionFailure({
        errorMessage: "browserType.launch: Executable doesn't exist",
      }).category,
      'BROWSER_LAUNCH'
    );
    assert.equal(
      classifyExecutionFailure({
        errorMessage: 'REQUIRES_CONFIGURATION: QA_USERNAME is not set',
      }).category,
      'CONFIGURATION'
    );
  });

  it('does not classify an assertion mismatch as a timeout or product-infrastructure error', () => {
    const row = classifyFailure(
      evidence({
        errorMessage: 'expect(received).toBe(expected)\nExpected: true\nReceived: false',
        durationMs: 800,
      })
    );
    assert.equal(row.executionCategory, 'ASSERTION_MISMATCH');
    assert.equal(row.retryableInfrastructure, false);
    assert.notEqual(row.ownerClassification, 'BROWSER');
  });
});
