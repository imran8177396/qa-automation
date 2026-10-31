import assert from 'node:assert/strict';
import { test } from 'node:test';
import { baselineCaptureRows } from './baseline-captures';

test('visual summary rows are used when present', () => {
  const rows = baselineCaptureRows(
    { baselinesMissing: [{ test: 'home', project: 'chromium', expectedPath: '/b/home.png', status: 'BASELINE_MISSING' }] },
    { baselineRows: [] }
  );
  assert.deepEqual(rows, [{ test: 'home', browser: 'chromium', expectedPath: '/b/home.png' }]);
});

test('failure analysis is the fallback and empty input yields no section rows', () => {
  const rows = baselineCaptureRows(
    { baselinesMissing: [] },
    {
      baselineRows: [
        {
          testId: "pages.spec.ts::home layout::chromium",
          classification: 'BASELINE_MISSING',
          evidenceExcerpt: "A snapshot doesn't exist at /b/home.png.",
          ruleFired: 'ERROR_TEXT_BASELINE_MISSING',
        },
      ],
    }
  );
  assert.equal(rows[0]?.browser, 'chromium');
  assert.equal(rows[0]?.expectedPath, '/b/home.png');
  assert.deepEqual(baselineCaptureRows({ baselinesMissing: [] }, { baselineRows: [] }), []);
});
