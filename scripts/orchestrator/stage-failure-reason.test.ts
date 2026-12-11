import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { PATHS } from '../lib/paths';
import { stageFailureReason } from './stage-failure-reason';

/** Temp reports root; tests never write into the project reports/ folder. */
function withReports(files: Record<string, unknown>, run: (root: string) => void): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-stage-reason-'));
  try {
    for (const [absolute, body] of Object.entries(files)) {
      const target = path.join(root, path.relative(PATHS.reports.root, absolute));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, JSON.stringify(body));
    }
    run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

describe('stageFailureReason', () => {
  it('names the failed share of checks for tally suites', () => {
    withReports({ [path.join(PATHS.reports.content, 'summary.json')]: { failCount: 14, passCount: 86 } }, (root) => {
      assert.equal(
        stageFailureReason({ key: 'content', exitCode: 1, reportsRoot: root }),
        '14 of 100 checks failed (exit code 1)'
      );
    });
  });

  it('names axe violations and responsive failures from their own summaries', () => {
    withReports(
      {
        [path.join(PATHS.reports.accessibility, 'summary.json')]: { violationCount: 66, pagesAnalyzed: 20 },
        [path.join(PATHS.reports.responsive, 'summary.json')]: { failureCount: 1 },
      },
      (root) => {
        assert.equal(
          stageFailureReason({ key: 'accessibility', exitCode: 1, reportsRoot: root }),
          '66 axe violations across 20 pages (exit code 1)'
        );
        assert.equal(
          stageFailureReason({ key: 'responsive', exitCode: 1, reportsRoot: root }),
          '1 responsive check failed (exit code 1)'
        );
      }
    );
  });

  it('returns undefined, never a guess, when the result files do not say what failed', () => {
    withReports({}, (root) => {
      assert.equal(stageFailureReason({ key: 'content', exitCode: 1, reportsRoot: root }), undefined);
      assert.equal(stageFailureReason({ key: 'accessibility', exitCode: 1, reportsRoot: root }), undefined);
      assert.equal(stageFailureReason({ key: 'unknown-stage', exitCode: 1, reportsRoot: root }), undefined);
    });
    withReports({ [path.join(PATHS.reports.security, 'summary.json')]: { failCount: 0, passCount: 9 } }, (root) => {
      assert.equal(stageFailureReason({ key: 'security', exitCode: 1, reportsRoot: root }), undefined);
    });
  });
});
