import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PlaywrightJsonReport } from '../lib/playwright-results';
import { scanVisualBaselines } from './missing-baselines';

function report(errors: Array<string | null>): PlaywrightJsonReport {
  return {
    suites: [
      {
        specs: errors.map((message, index) => ({
          title: `page ${index}`,
          tests: [
            {
              projectName: 'chromium',
              results: [{ status: message === null ? 'passed' : 'failed', errors: message ? [{ message }] : [] }],
            },
          ],
        })),
      },
    ],
  };
}

const MISSING = "Error: A snapshot doesn't exist at D:/x/visual-baselines/win32/chromium/home-full.png.";

test('missing baselines are BASELINE_MISSING and kept apart from real failures', () => {
  const scan = scanVisualBaselines(report([MISSING, 'Error: Screenshot comparison failed', null]), false);
  assert.equal(scan.missing.length, 1);
  assert.equal(scan.missing[0]?.status, 'BASELINE_MISSING');
  assert.match(scan.missing[0]?.expectedPath ?? '', /home-full\.png$/);
  assert.equal(scan.otherFailureCount, 1);
});

test('requireMissingBaseline keeps them as FAIL', () => {
  const scan = scanVisualBaselines(report([MISSING]), true);
  assert.equal(scan.missing[0]?.status, 'FAIL');
});

test('no report yields nothing', () => {
  assert.deepEqual(scanVisualBaselines(null, false), { missing: [], otherFailureCount: 0 });
});
