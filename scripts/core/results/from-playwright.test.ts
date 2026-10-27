import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { casesFromCanonical, computeRunMetrics } from '../../metrics/calculate';
import { canonicalAttemptsFromPlaywrightReport } from './from-playwright';
import { buildCanonicalStore } from './persist';
import type { CanonicalAttempt } from './types';

const report = {
  suites: [
    {
      title: 'home.spec.ts',
      file: 'home.spec.ts',
      specs: [
        {
          title: 'loads home',
          file: 'home.spec.ts',
          ok: true,
          tests: [{ projectName: 'chromium', results: [{ status: 'passed', retry: 0, duration: 10, attachments: [] }] }],
        },
        {
          title: 'shows title',
          file: 'home.spec.ts',
          ok: false,
          tests: [
            {
              projectName: 'chromium',
              results: [
                {
                  status: 'failed',
                  retry: 0,
                  duration: 10,
                  errors: [{ message: 'expect(received).toBe(expected)\n\nExpected: "Home"\nReceived: "Error"' }],
                  attachments: [],
                },
              ],
            },
          ],
        },
        {
          title: 'optional banner',
          file: 'home.spec.ts',
          ok: true,
          tests: [{ projectName: 'chromium', results: [{ status: 'skipped', retry: 0, duration: 0, attachments: [] }] }],
        },
      ],
    },
  ],
};

function withFixture(run: (resultsPath: string, evidenceDir: string) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-from-playwright-'));
  try {
    const resultsPath = path.join(dir, 'reports', 'playwright', 'e2e', 'results.json');
    fs.mkdirSync(path.dirname(resultsPath), { recursive: true });
    fs.writeFileSync(resultsPath, JSON.stringify(report), 'utf8');
    run(resultsPath, path.join(dir, 'history', 'RUN-1', 'evidence'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const byTitle = (attempts: CanonicalAttempt[], title: string) => {
  const row = attempts.find((attempt) => attempt.sourceTitle === title);
  assert.ok(row, `attempt for ${title}`);
  return row;
};

const resultsRefs = (attempt: CanonicalAttempt) => attempt.evidence.filter((ref) => ref.kind === 'playwright-results');

function metricsFor(attempts: CanonicalAttempt[]) {
  const store = buildCanonicalStore({ attempts, runId: 'RUN-1' });
  return computeRunMetrics({ cases: casesFromCanonical(store.attempts, store.outcomes), attemptTotal: attempts.length });
}

describe('canonicalAttemptsFromPlaywrightReport evidence', () => {
  it('references a run-specific copy of the results JSON for passed results only', () => {
    withFixture((resultsPath, evidenceDir) => {
      const attempts = canonicalAttemptsFromPlaywrightReport('e2e', { runId: 'RUN-1' }, null, { resultsPath, evidenceDir });
      const copy = path.join(evidenceDir, 'playwright', 'e2e', 'results.json');

      const passed = byTitle(attempts, 'loads home');
      assert.deepEqual(resultsRefs(passed), [{ kind: 'playwright-results', path: copy, available: true }]);
      assert.equal(passed.assertionRan, true);
      assert.equal(passed.evidencePresent, true);
      assert.equal(passed.canonicalStatus, 'PASSED');

      assert.deepEqual(resultsRefs(byTitle(attempts, 'shows title')), []);
      const skipped = byTitle(attempts, 'optional banner');
      assert.deepEqual(resultsRefs(skipped), []);
      assert.equal(skipped.evidencePresent, false);

      assert.equal(fs.readFileSync(copy, 'utf8'), JSON.stringify(report));
      fs.writeFileSync(resultsPath, JSON.stringify({ suites: [] }), 'utf8');
      assert.equal(fs.readFileSync(copy, 'utf8'), JSON.stringify(report), 'copy survives the next run overwriting results.json');
    });
  });

  it('counts passed Playwright results in the product pass rate', () => {
    withFixture((resultsPath, evidenceDir) => {
      const attempts = canonicalAttemptsFromPlaywrightReport('e2e', { runId: 'RUN-1' }, null, { resultsPath, evidenceDir });
      // An unclassified failure has no APPLICATION owner yet, so it is outside the product denominator.
      assert.equal(byTitle(attempts, 'shows title').canonicalStatus, 'NEEDS_REVIEW');
      const metrics = metricsFor(attempts);
      assert.equal(metrics.productPassRate.numerator, 1);
      assert.equal(metrics.productPassRate.denominator, 1);
      assert.equal(metrics.productPassRate.percent, 100);
    });
  });

  it('adds no reference and writes no copy without a run evidence folder', () => {
    withFixture((resultsPath, evidenceDir) => {
      const attempts = canonicalAttemptsFromPlaywrightReport('e2e', { runId: 'RUN-1' }, null, { resultsPath });
      assert.deepEqual(resultsRefs(byTitle(attempts, 'loads home')), []);
      assert.equal(fs.existsSync(evidenceDir), false);
      assert.equal(metricsFor(attempts).productPassRate.numerator, 0);
    });
  });
});
