import path from 'path';
import { readJsonIfExists } from '../discovery/write-json';
import { PATHS } from '../lib/paths';
import { readStageExecutedCounts, reportPathUnder } from './stage-outcome';

interface CountSummary {
  failCount?: number;
  passCount?: number;
  failureCount?: number;
  violationCount?: number;
  pagesAnalyzed?: number;
}

/** Suites whose own summary.json carries failCount / passCount. */
const TALLY_SUMMARY_DIRS: Record<string, string> = {
  content: PATHS.reports.content,
  seo: PATHS.reports.seo,
  security: PATHS.reports.security,
  'console-network': PATHS.reports.consoleNetwork,
  smoke: PATHS.reports.smoke,
  regression: PATHS.reports.regression,
  localization: PATHS.reports.localization,
};

const PLAYWRIGHT_RESULT_KEYS = new Set(['e2e', 'visual', 'cross-browser']);

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function describe(key: string, reportsRoot?: string): string | null {
  const at = reportPathUnder(reportsRoot ?? PATHS.reports.root);

  if (PLAYWRIGHT_RESULT_KEYS.has(key)) {
    const counts = readStageExecutedCounts(key, reportsRoot);
    return counts && counts.failedCount > 0
      ? `${counts.failedCount} of ${plural(counts.executedCount, 'test')} failed`
      : null;
  }

  if (key === 'accessibility') {
    const raw = readJsonIfExists<CountSummary>(at(path.join(PATHS.reports.accessibility, 'summary.json')));
    if (!raw || typeof raw.violationCount !== 'number' || raw.violationCount <= 0) return null;
    return typeof raw.pagesAnalyzed === 'number'
      ? `${plural(raw.violationCount, 'axe violation')} across ${plural(raw.pagesAnalyzed, 'page')}`
      : plural(raw.violationCount, 'axe violation');
  }

  if (key === 'responsive') {
    const raw = readJsonIfExists<CountSummary>(at(path.join(PATHS.reports.responsive, 'summary.json')));
    return raw && typeof raw.failureCount === 'number' && raw.failureCount > 0
      ? `${plural(raw.failureCount, 'responsive check')} failed`
      : null;
  }

  const dir = TALLY_SUMMARY_DIRS[key];
  if (dir) {
    const raw = readJsonIfExists<CountSummary>(at(path.join(dir, 'summary.json')));
    const failed = raw?.failCount ?? 0;
    if (!raw || failed <= 0) return null;
    const checks = failed + (raw.passCount ?? 0);
    return `${failed} of ${plural(checks, 'check')} failed`;
  }
  return null;
}

/**
 * Specific reason for a stage that exited non-zero, read from the suite's own result files. Returns undefined when the
 * files do not say what failed, so the caller keeps its generic "Exit code N" rather than inventing a cause.
 */
export function stageFailureReason(input: {
  key: string;
  exitCode: number | null;
  reportsRoot?: string;
}): string | undefined {
  const detail = describe(input.key, input.reportsRoot);
  if (!detail) return undefined;
  return `${detail} (exit code ${input.exitCode ?? 'null'})`;
}
