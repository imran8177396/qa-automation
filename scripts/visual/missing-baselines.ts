import { combinedErrorMessage, walkPlaywrightSpecs, type PlaywrightJsonReport } from '../lib/playwright-results';

const MISSING_BASELINE_TEXT = /A snapshot doesn't exist at\s+(.+?)\.?(?:\r?\n|$)/i;

export interface MissingBaselineRow {
  test: string;
  project: string;
  expectedPath: string;
  /** BASELINE_MISSING normally; FAIL when visual.requireMissingBaseline is true. */
  status: 'BASELINE_MISSING' | 'FAIL';
}

export interface VisualBaselineScan {
  missing: MissingBaselineRow[];
  /** Failed visual results that are NOT a missing baseline (real mismatches, timeouts, …). */
  otherFailureCount: number;
}

/** Reads the visual Playwright JSON and separates missing-baseline results from every other failure. */
export function scanVisualBaselines(
  report: PlaywrightJsonReport | null,
  requireMissingBaseline: boolean
): VisualBaselineScan {
  const missing: MissingBaselineRow[] = [];
  let otherFailureCount = 0;
  if (!report) return { missing, otherFailureCount };
  for (const spec of walkPlaywrightSpecs(report.suites)) {
    for (const test of spec.tests ?? []) {
      const results = test.results ?? [];
      const last = results[results.length - 1];
      if (!last || (last.status !== 'failed' && last.status !== 'timedOut')) continue;
      const match = MISSING_BASELINE_TEXT.exec(combinedErrorMessage(last));
      if (match) {
        missing.push({
          test: spec.title ?? 'unnamed',
          project: test.projectName ?? test.projectId ?? 'unknown',
          expectedPath: match[1]!.trim(),
          status: requireMissingBaseline ? 'FAIL' : 'BASELINE_MISSING',
        });
      } else {
        otherFailureCount += 1;
      }
    }
  }
  return { missing, otherFailureCount };
}
