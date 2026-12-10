import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PlaywrightJsonReport } from '../lib/playwright-results';
import {
  evaluateFixtureRun,
  formatFixtureGate,
  loadExpectedFixtureDefects,
  type ExpectedFixtureDefect,
} from './expected-fixture-defects';

const DEFECTS: ExpectedFixtureDefect[] = [
  {
    id: 'FX-404-missing-page',
    description: 'missing page',
    evidence: 'fixtures/site/index.html:18',
    specFile: 'discovery-checks.spec.ts',
    errorPattern: '/missing-page\\.html returned 404',
  },
];

type Row = { project: string; statuses: string[]; error?: string; file?: string; title?: string };

function report(rows: Row[]): PlaywrightJsonReport {
  return {
    suites: [
      {
        title: 'suite',
        specs: rows.map((row) => ({
          title: row.title ?? 'a check',
          file: row.file ?? 'tests/e2e/generated/discovery-checks.spec.ts',
          tests: [
            {
              projectName: row.project,
              results: row.statuses.map((status) => ({
                status,
                error: status === 'passed' ? undefined : { message: row.error ?? 'boom' },
              })),
            },
          ],
        })),
      },
    ],
  };
}

const missingPage = (project: string): Row => ({
  project,
  statuses: ['failed', 'failed'],
  error: 'Error: http://127.0.0.1:4173/missing-page.html returned 404',
});
const passing = (project: string): Row => ({ project, statuses: ['passed'] });

describe('fixture CI gate (expected defects)', () => {
  it('passes when only expected defects fail and each is detected in every browser', () => {
    const result = evaluateFixtureRun(
      [
        { suite: 'e2e', report: report([passing('chromium'), passing('firefox')]) },
        { suite: 'generated-check', report: report([missingPage('chromium'), missingPage('firefox'), passing('firefox')]) },
      ],
      DEFECTS
    );
    assert.equal(result.ok, true, formatFixtureGate(result));
    assert.equal(result.expectedFailures.length, 2);
  });

  it('fails on any failure that is not an expected defect', () => {
    const result = evaluateFixtureRun(
      [
        {
          suite: 'e2e',
          report: report([
            missingPage('chromium'),
            { project: 'chromium', statuses: ['failed'], error: 'Error: /contact.html/ should return a successful status', file: 'tests/e2e/social-links.spec.ts' },
          ]),
        },
        { suite: 'generated-check', report: report([]) },
      ],
      DEFECTS
    );
    assert.equal(result.ok, false);
    assert.equal(result.unexpectedFailures.length, 1);
    assert.match(formatFixtureGate(result), /UNEXPECTED failure \[chromium\] social-links\.spec\.ts/);
  });

  it('does not accept the expected error from a different spec file', () => {
    const result = evaluateFixtureRun(
      [{ suite: 'e2e', report: report([{ ...missingPage('chromium'), file: 'tests/e2e/home.spec.ts' }]) }],
      DEFECTS
    );
    assert.equal(result.ok, false);
    assert.equal(result.unexpectedFailures.length, 1);
  });

  it('fails when an expected defect is no longer detected in a browser that ran', () => {
    const result = evaluateFixtureRun(
      [{ suite: 'generated-check', report: report([missingPage('chromium'), passing('webkit')]) }],
      DEFECTS
    );
    assert.equal(result.ok, false);
    assert.deepEqual(result.undetected, [{ defectId: 'FX-404-missing-page', project: 'webkit' }]);
    assert.match(formatFixtureGate(result), /NOT DETECTED \[webkit\] expected fixture defect FX-404-missing-page/);
  });

  it('uses the final attempt: a retry that passed is not a failure', () => {
    const result = evaluateFixtureRun(
      [
        {
          suite: 'generated-check',
          report: report([missingPage('chromium'), { project: 'chromium', statuses: ['failed', 'passed'], error: 'flaky' }]),
        },
      ],
      DEFECTS
    );
    assert.equal(result.ok, true, formatFixtureGate(result));
  });

  it('a missing or stale results file, or no results at all, is never a pass', () => {
    const missing = evaluateFixtureRun([{ suite: 'e2e', report: null }, { suite: 'generated-check', report: report([missingPage('chromium')]) }], DEFECTS);
    assert.equal(missing.ok, false);
    assert.deepEqual(missing.missingSuites, ['e2e']);

    const empty = evaluateFixtureRun([{ suite: 'e2e', report: report([]) }], []);
    assert.equal(empty.ok, false);
    assert.match(formatFixtureGate(empty), /No test results were found/);
  });

  it('the committed expected-defects file is valid and every entry points at fixture evidence', () => {
    const defects = loadExpectedFixtureDefects();
    assert.ok(defects.length > 0);
    for (const defect of defects) {
      assert.match(defect.evidence, /^fixtures\/site\/[\w.-]+\.html:\d+$/);
    }
  });
});
