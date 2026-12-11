import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { NOT_AVAILABLE } from '../lib/suite-origin';
import { classifyFailure } from './classify';
import { classifyOwner } from './owner';
import type { FailureClass, FailureEvidence } from './types';

const FIXTURES = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures', 'synthetic-errors.json'), 'utf8')
) as Record<string, { errorMessage: string; stackTrace: string }>;

function evidence(partial: Partial<FailureEvidence>): FailureEvidence {
  return {
    id: 'FIX-0001',
    source: 'e2e',
    title: 'synthetic',
    testId: 'tests/e2e/synthetic.spec.ts::synthetic::chromium',
    specFile: 'tests/e2e/synthetic.spec.ts',
    projectName: 'chromium',
    errorMessage: NOT_AVAILABLE,
    stackTrace: NOT_AVAILABLE,
    durationMs: NOT_AVAILABLE,
    retryCount: 0,
    attemptStatuses: ['failed'],
    screenshotPath: null,
    screenshotPresent: false,
    tracePath: null,
    videoPath: null,
    ...partial,
  };
}

function fromFixture(name: keyof typeof FIXTURES, extra: Partial<FailureEvidence> = {}): FailureEvidence {
  const fixture = FIXTURES[name];
  return evidence({
    errorMessage: fixture.errorMessage,
    stackTrace: fixture.stackTrace,
    ...extra,
  });
}

function ownerOf(name: keyof typeof FIXTURES, extra?: Partial<FailureEvidence>, mechanism?: FailureClass) {
  const row = fromFixture(name, extra);
  if (mechanism) return classifyOwner(row, mechanism);
  return classifyFailure(row);
}

describe('owner classification fixtures', () => {
  it('classifies axe / heading failures as APPLICATION', () => {
    const row = classifyFailure(fromFixture('applicationAxe', { source: 'accessibility' }));
    assert.equal(row.ownerClassification, 'APPLICATION');
    assert.equal(row.originalStatus, 'FAIL');
    assert.notEqual(row.ownerClassification, 'UNKNOWN');
  });

  it('classifies SEO missing-h1 fixture as APPLICATION', () => {
    const row = classifyFailure(fromFixture('applicationSeo', { source: 'seo', title: 'missing-h1' }));
    assert.equal(row.ownerClassification, 'APPLICATION');
    assert.equal(row.classification, 'ASSERTION_FAILURE');
  });

  it('classifies missing security header fixture as APPLICATION', () => {
    const row = classifyFailure(
      fromFixture('applicationSecurityHeader', { source: 'security', title: 'content-security-policy' })
    );
    assert.equal(row.ownerClassification, 'APPLICATION');
  });

  it('classifies locator timeout as AUTOMATION (mechanism ELEMENT_TIMEOUT)', () => {
    const row = classifyFailure(
      fromFixture('automationLocatorTimeout', { durationMs: 15_200 })
    );
    assert.equal(row.classification, 'ELEMENT_TIMEOUT');
    assert.equal(row.ownerClassification, 'AUTOMATION');
  });

  it('classifies assertion mismatch as APPLICATION and does not convert to PASS', () => {
    const row = classifyFailure(fromFixture('assertionMismatch', { durationMs: 800 }));
    assert.equal(row.classification, 'ASSERTION_FAILURE');
    assert.equal(row.ownerClassification, 'APPLICATION');
    assert.equal(row.originalStatus, 'FAIL');
  });

  it('classifies missing browser binary as ENVIRONMENT', () => {
    const row = classifyFailure(fromFixture('environmentBrowserMissing', { durationMs: 20 }));
    assert.equal(row.classification, 'ENVIRONMENT');
    assert.equal(row.ownerClassification, 'ENVIRONMENT');
  });

  it('classifies fixture/seed data text as TEST_DATA', () => {
    const row = classifyFailure(fromFixture('testDataFixture', { durationMs: 400 }));
    assert.equal(row.ownerClassification, 'TEST_DATA');
  });

  it('classifies missing credentials as CONFIGURATION', () => {
    const row = classifyFailure(fromFixture('configurationMissing'));
    assert.equal(row.ownerClassification, 'CONFIGURATION');
  });

  it('classifies connection refused as NETWORK', () => {
    const row = classifyFailure(fromFixture('networkRefused', { durationMs: 80 }));
    assert.equal(row.classification, 'NETWORK_ERROR');
    assert.equal(row.ownerClassification, 'NETWORK');
  });

  it('owns a DNS failure as NETWORK even when the mechanism was a navigation timeout', () => {
    const row = classifyOwner(
      evidence({ errorMessage: 'Error: page.goto: Could not resolve hostname', stackTrace: NOT_AVAILABLE }),
      'NAVIGATION_TIMEOUT'
    );
    assert.equal(row.ownerClassification, 'NETWORK');
    assert.equal(row.ownerRuleFired, 'ERROR_TEXT_NETWORK');
  });

  it('classifies Firefox teardown + Browser logs as BROWSER', () => {
    const row = classifyFailure(
      fromFixture('browserFirefoxTeardown', { projectName: 'firefox', durationMs: 60_100 })
    );
    assert.equal(row.ownerClassification, 'BROWSER');
  });

  it('classifies missing module as DEPENDENCY', () => {
    const row = classifyFailure(fromFixture('dependencyMissingModule', { source: 'dependencies' }));
    assert.equal(row.ownerClassification, 'DEPENDENCY');
  });

  it('records UNKNOWN with reason when evidence is insufficient', () => {
    const row = ownerOf('insufficient');
    assert.equal(row.ownerClassification, 'UNKNOWN');
    assert.match(row.ownerRationale ?? '', /Insufficient evidence/i);
  });

  it('classifies a missing accessible name as APPLICATION confirmed', () => {
    const row = classifyFailure(
      evidence({
        source: 'generated-check',
        errorMessage: 'Error: INV-0371-SCREEN-001-a11y-labels missing accessible name',
      })
    );
    assert.equal(row.ownerClassification, 'APPLICATION');
    assert.equal(row.confirmed, true);
  });

  it('classifies a missing rel=noopener / noreferrer as APPLICATION confirmed', () => {
    for (const errorMessage of [
      'Error: / [non-footer #0] href="https://wa.me/923000000000" rel must include noopener (got rel="")\n\nexpect(received).toBeTruthy()\n\nReceived: false',
      'Error: / [non-footer #0] href="https://wa.me/923000000000" rel must include noreferrer (got rel="")\n\nexpect(received).toBeTruthy()\n\nReceived: false',
    ]) {
      const row = classifyFailure(evidence({ errorMessage, durationMs: 10_227 }));
      assert.equal(row.ownerClassification, 'APPLICATION');
      assert.equal(row.confirmed, true);
    }
  });

  it('classifies a missing visual baseline as CONFIGURATION, not an assertion failure', () => {
    const row = classifyFailure(
      evidence({
        source: 'visual',
        errorMessage:
          "Error: A snapshot doesn't exist at D:\\SQA\\qa-automation\\visual-baselines\\win32\\chromium\\discovery-home-full.png, writing actual.",
        stackTrace: '    at VisualPage.expectPageScreenshot (pages\\VisualPage.ts:70:5)\n    await expect(this.page).toHaveScreenshot(name)',
        durationMs: 10_048,
      })
    );
    assert.equal(row.ownerClassification, 'CONFIGURATION');
    assert.equal(row.ownerRuleFired, 'ERROR_TEXT_MISSING_BASELINE');
    assert.equal(row.confirmed, undefined);
    assert.equal(row.originalStatus, 'FAIL');
  });

  it('marks a stage finding as APPLICATION confirmed', () => {
    const row = classifyFailure(
      fromFixture('applicationSecurityHeader', { source: 'security', title: 'content-security-policy' })
    );
    assert.equal(row.ownerRuleFired, 'SOURCE_APPLICATION_QUALITY');
    assert.equal(row.confirmed, true);
  });
});
