import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NOT_AVAILABLE } from '../lib/suite-origin';
import { classifyFailure, isDurationNearTimeout, TIMEOUT_PROXIMITY_RATIO } from './classify';
import { DEFAULT_CLASSIFICATION_TIMEOUTS_MS, timeoutMsFromErrorText } from './timeouts';
import { toAnalysisFinding, type FailureEvidence } from './types';

function evidence(partial: Partial<FailureEvidence>): FailureEvidence {
  return {
    id: 'PW-0001',
    source: 'e2e',
    title: 'example',
    testId: 'tests/e2e/example.spec.ts::example::chromium',
    specFile: 'tests/e2e/example.spec.ts',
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

describe('timeout proximity', () => {
  it('treats a duration within 5% of a configured timeout as near', () => {
    const nav = DEFAULT_CLASSIFICATION_TIMEOUTS_MS.navigationTimeoutMs;
    assert.equal(isDurationNearTimeout(nav, nav), true);
    assert.equal(isDurationNearTimeout(nav * (1 - TIMEOUT_PROXIMITY_RATIO), nav), true);
    assert.equal(isDurationNearTimeout(nav * (1 + TIMEOUT_PROXIMITY_RATIO), nav), true);
    assert.equal(isDurationNearTimeout(nav * (1 - TIMEOUT_PROXIMITY_RATIO - 0.01), nav), false);
  });

  it('reads the timeout from every Playwright wording', () => {
    assert.equal(timeoutMsFromErrorText('locator.click: Timeout 15000ms exceeded.'), 15_000);
    assert.equal(timeoutMsFromErrorText('Test timeout of 60000ms exceeded.'), 60_000);
    assert.equal(timeoutMsFromErrorText('Error: Timed out 10000ms waiting for expect(locator).toBeVisible()'), 10_000);
    assert.equal(timeoutMsFromErrorText('Received: "https://example.com/"\nTimeout:  20000ms'), 20_000);
    assert.equal(timeoutMsFromErrorText('expect(received).toBe(expected)'), null);
  });
});

describe('classifyFailure', () => {
  it('classifies duration near navigation timeout as NAVIGATION_TIMEOUT, not assertion', () => {
    const row = classifyFailure(
      evidence({
        errorMessage:
          'page.waitForURL: Timeout 35000ms exceeded.\n=========================== logs ===========================\nwaiting for navigation to "https://example.com/" until "load"',
        durationMs: 34_200,
      })
    );
    assert.equal(row.classification, 'NAVIGATION_TIMEOUT');
    assert.equal(row.ruleFired, 'TIMEOUT_NEAR_DURATION_NAVIGATION');
    assert.match(row.rationale, /not an assertion failure/);
  });

  it('classifies duration near test timeout as NAVIGATION_TIMEOUT', () => {
    const row = classifyFailure(
      evidence({
        errorMessage: '\u001b[31mTest timeout of 60000ms exceeded.\u001b[39m',
        durationMs: 60_123,
      })
    );
    assert.equal(row.classification, 'NAVIGATION_TIMEOUT');
    assert.equal(row.ruleFired, 'TIMEOUT_NEAR_DURATION_NAVIGATION');
  });

  it('classifies duration near expect/action timeout as ELEMENT_TIMEOUT, not assertion', () => {
    const row = classifyFailure(
      evidence({
        errorMessage:
          "Error: Timed out 10000ms waiting for expect(locator).toBeVisible()\n\nLocator: getByRole('button')\nExpected: visible\nReceived: <element(s) not found>",
        durationMs: 9_800,
      })
    );
    assert.equal(row.classification, 'ELEMENT_TIMEOUT');
    assert.equal(row.ruleFired, 'TIMEOUT_NEAR_DURATION_ELEMENT');
  });

  it('classifies duration near action timeout with locator text as ELEMENT_TIMEOUT', () => {
    const row = classifyFailure(
      evidence({
        errorMessage: 'locator.click: Timeout 15000ms exceeded. waiting for locator("button")',
        durationMs: 15_200,
      })
    );
    assert.equal(row.classification, 'ELEMENT_TIMEOUT');
    assert.equal(row.ruleFired, 'TIMEOUT_NEAR_DURATION_ELEMENT');
  });

  it('classifies assertion mismatch far from any timeout as ASSERTION_FAILURE', () => {
    const row = classifyFailure(
      evidence({
        errorMessage: 'expect(received).toBe(expected)\nExpected: true\nReceived: false',
        durationMs: 1_200,
      })
    );
    assert.equal(row.classification, 'ASSERTION_FAILURE');
    assert.equal(row.ruleFired, 'ERROR_TEXT_ASSERTION');
  });

  it('classifies connection refusal as NETWORK_ERROR', () => {
    const row = classifyFailure(
      evidence({
        errorMessage: 'page.goto: net::ERR_CONNECTION_REFUSED at https://example.com',
        durationMs: 80,
      })
    );
    assert.equal(row.classification, 'NETWORK_ERROR');
    assert.equal(row.ruleFired, 'ERROR_TEXT_NETWORK');
  });

  it('classifies WebKit, Firefox, and Chromium DNS failures as NETWORK_ERROR, not NAVIGATION_TIMEOUT', () => {
    const messages = [
      'Error: page.goto: Could not resolve hostname\nCall log:\n  - navigating to "https://www.example.com/", waiting until "domcontentloaded"',
      'Error: page.goto: NS_ERROR_UNKNOWN_HOST\nCall log:\n  - navigating to "https://www.example.com/", waiting until "domcontentloaded"',
      'Error: page.goto: net::ERR_NAME_NOT_RESOLVED at https://www.example.com/',
    ];
    for (const errorMessage of messages) {
      const row = classifyFailure(evidence({ errorMessage, durationMs: 120 }));
      assert.equal(row.classification, 'NETWORK_ERROR', errorMessage);
      assert.equal(row.ruleFired, 'ERROR_TEXT_NETWORK', errorMessage);
      assert.equal(row.ownerClassification, 'NETWORK', errorMessage);
      assert.equal(row.executionCategory, 'NETWORK_OR_DEPENDENCY', errorMessage);
    }
  });

  it('classifies page console errors as CONSOLE_ERROR', () => {
    const row = classifyFailure(
      evidence({
        errorMessage: 'pageerror: Uncaught exception in page: TypeError: x is undefined',
        durationMs: 400,
      })
    );
    assert.equal(row.classification, 'CONSOLE_ERROR');
    assert.equal(row.ruleFired, 'ERROR_TEXT_CONSOLE');
  });

  it('does not treat Firefox Browser logs console.error as CONSOLE_ERROR', () => {
    const row = classifyFailure(
      evidence({
        errorMessage:
          'Tearing down "context" exceeded the test timeout of 60000ms.\nBrowser logs:\nconsole.error: services.settings',
        durationMs: 68_472,
      })
    );
    assert.notEqual(row.classification, 'CONSOLE_ERROR');
    assert.equal(row.classification, 'NAVIGATION_TIMEOUT');
    assert.equal(row.ownerClassification, 'BROWSER');
  });

  it('classifies missing browser binary as ENVIRONMENT', () => {
    const row = classifyFailure(
      evidence({
        errorMessage: "browserType.launch: Executable doesn't exist. Run npx playwright install",
        durationMs: 20,
      })
    );
    assert.equal(row.classification, 'ENVIRONMENT');
    assert.equal(row.ruleFired, 'ERROR_TEXT_ENVIRONMENT');
  });

  it('classifies mixed pass/fail attempts as FLAKY', () => {
    const row = classifyFailure(
      evidence({
        errorMessage: 'expect(received).toBe(expected)\nExpected: 1\nReceived: 0',
        durationMs: 900,
        attemptStatuses: ['failed', 'passed', 'failed'],
      })
    );
    assert.equal(row.classification, 'FLAKY');
    assert.equal(row.ruleFired, 'MIXED_RETRY_OUTCOMES');
  });

  it('falls back to error-text navigation timeout when duration is NOT_AVAILABLE', () => {
    const row = classifyFailure(
      evidence({
        errorMessage: 'page.goto: Timeout 35000ms exceeded. waiting for navigation',
        durationMs: NOT_AVAILABLE,
      })
    );
    assert.equal(row.classification, 'NAVIGATION_TIMEOUT');
    assert.equal(row.ruleFired, 'ERROR_TEXT_NAVIGATION_TIMEOUT');
  });

  it('gives the same class to the same text regardless of duration', () => {
    const errorMessage =
      'Error: Responsive check: header / nav / footer / hero / media\nAffected element: img:Veterinary Healthcare\nExpected: image file loaded (naturalWidth > 0)\nActual: naturalWidth=0\n\nexpect(received).toBeTruthy()\n\nReceived: false';
    const rows = [1_200, 9_537, 10_227, 34_008, 60_000].map((durationMs) =>
      classifyFailure(evidence({ source: 'responsive', errorMessage, durationMs }))
    );
    for (const row of rows) {
      assert.equal(row.classification, 'ASSERTION_FAILURE');
      assert.equal(row.ruleFired, 'ERROR_TEXT_ASSERTION');
      assert.equal(row.ownerClassification, rows[0]!.ownerClassification);
    }
  });

  it('classifies each Error block of a combined soft-assertion message separately', () => {
    const image =
      'Error: Responsive check: header / nav / footer / hero / media\nPage: home (/)\nAffected element: img:Human Healthcare\nExpected: image file loaded (naturalWidth > 0)\nActual: naturalWidth=0\n\nexpect(received).toBeTruthy()\n\nReceived: false';
    const navigation =
      'Error: Responsive check: in-scope navigation works\nexpect(page).toHaveURL(expected) failed\n\nExpected: predicate to succeed\nReceived: "https://www.example.com/"\nTimeout:  20000ms\n\nexpect(received).toBeTruthy()\n\nReceived: false';
    const select =
      "Error: Responsive check: header / nav / footer / hero / media\nlocator.selectOption: Timeout 20000ms exceeded.\nCall log:\n  - waiting for locator('select')\n    - did not find some options";
    const frame = '\n\n  20 |   x();\n> 22 |   expect.soft(false, msg).toBeTruthy();\n     |                ^\n    at tests/e2e/responsive/responsive.spec.ts:22:74';

    const withNav = classifyFailure(
      evidence({ source: 'responsive', errorMessage: `${image}\n${image}${frame}\n${navigation}\n${navigation}${frame}`, durationMs: 26_468 })
    );
    assert.deepEqual(
      withNav.checks?.map((check) => [check.check, check.ownerClassification]),
      [
        ['Responsive check: header / nav / footer / hero / media', 'APPLICATION'],
        ['Responsive check: in-scope navigation works', 'ENVIRONMENT'],
      ]
    );
    assert.equal(withNav.ownerClassification, 'APPLICATION');

    const withSelect = classifyFailure(
      evidence({ source: 'responsive', errorMessage: `${image}\n${select}`, durationMs: 22_525 })
    );
    assert.equal(withSelect.checks?.[0]?.ownerClassification, 'APPLICATION');
    assert.equal(withSelect.checks?.[1]?.ownerClassification, 'AUTOMATION');
    assert.equal(withSelect.ownerClassification, 'APPLICATION');

    const selectOnly = classifyFailure(evidence({ source: 'responsive', errorMessage: select, durationMs: 22_525 }));
    assert.equal(selectOnly.checks?.length, 1);
    assert.equal(selectOnly.ownerClassification, 'AUTOMATION');
  });

  it('takes the row class from the first non-UNKNOWN block when no block is APPLICATION', () => {
    const row = classifyFailure(
      evidence({
        errorMessage:
          'Error: something odd happened\nError: locator.click: Timeout 15000ms exceeded. waiting for locator("button")',
      })
    );
    assert.deepEqual(row.checks?.map((check) => check.ownerClassification), ['UNKNOWN', 'AUTOMATION']);
    assert.equal(row.ownerClassification, 'AUTOMATION');
  });

  it('classifies a missing visual baseline as CONFIGURATION on every duration', () => {
    const errorMessage =
      "Error: A snapshot doesn't exist at D:\\SQA\\qa-automation\\visual-baselines\\win32\\webkit\\discovery-home-full-375.png, writing actual.";
    const stackTrace = '    at VisualPage.expectPageScreenshot (pages\\VisualPage.ts:70:5)';
    for (const durationMs of [2_300, 10_048, 15_100]) {
      const row = classifyFailure(evidence({ source: 'visual', errorMessage, stackTrace, durationMs }));
      assert.equal(row.ownerClassification, 'CONFIGURATION');
      assert.equal(row.ownerRuleFired, 'ERROR_TEXT_MISSING_BASELINE');
    }
  });

  it('marks a generic assertion failure as APPLICATION not confirmed, with the confirm-first recommendation', () => {
    const row = classifyFailure(
      evidence({
        errorMessage:
          'Error: Responsive check: does not clip landmark content\nAffected element: footer\nExpected: footer does not clip its content on the x-axis\nActual: content is clipped by 206px\n\nexpect(received).toBeTruthy()\n\nReceived: false',
        durationMs: 4_100,
      })
    );
    assert.equal(row.classification, 'ASSERTION_FAILURE');
    assert.equal(row.ownerClassification, 'APPLICATION');
    assert.equal(row.ownerRuleFired, 'MECHANISM_APPLICATION');
    assert.equal(row.confirmed, false);
    assert.match(row.ownerRationale ?? '', /not confirmed/);
    assert.equal(row.checks?.[0]?.confirmed, false);
    const finding = toAnalysisFinding(row);
    assert.equal(finding.confirmed, false);
    assert.equal(
      finding.recommendation,
      'Confirm against the live page before filing as a product defect. Do not weaken the assertion.'
    );
  });

  it('records UNKNOWN and NOT_AVAILABLE excerpt when no error text exists', () => {
    const row = classifyFailure(evidence({ errorMessage: NOT_AVAILABLE, stackTrace: NOT_AVAILABLE }));
    assert.equal(row.classification, 'UNKNOWN');
    assert.equal(row.ruleFired, 'INSUFFICIENT_EVIDENCE');
    assert.equal(row.evidenceExcerpt, NOT_AVAILABLE);
  });
});
