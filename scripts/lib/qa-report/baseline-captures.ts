import type { FailureAnalysisSectionModel, VisualSectionModel } from './load-section-artifacts';

export interface BaselineCaptureRow {
  test: string;
  browser: string;
  expectedPath: string;
}

/**
 * Rows for section 2.15.1. The visual summary is the primary source; the failure analysis is the fallback
 * when the visual summary predates the baselinesMissing field.
 */
export function baselineCaptureRows(
  visual: Pick<VisualSectionModel, 'baselinesMissing'>,
  failure: Pick<FailureAnalysisSectionModel, 'baselineRows'>
): BaselineCaptureRow[] {
  if (visual.baselinesMissing.length > 0) {
    return visual.baselinesMissing.map((row) => ({
      test: row.test,
      browser: row.project,
      expectedPath: row.expectedPath,
    }));
  }
  return failure.baselineRows.map((row) => {
    const path = /A snapshot doesn't exist at\s+(\S+?)\.?(?:\s|$)/i.exec(row.evidenceExcerpt)?.[1];
    const parts = row.testId.split('::');
    return { test: parts.slice(0, -1).join('::') || row.testId, browser: parts.at(-1) ?? 'n/a', expectedPath: path ?? 'n/a' };
  });
}

export const BASELINE_CAPTURE_NOTE =
  'These visual checks had no approved baseline, so none could be compared. They are informational, not product defects, and are excluded from failure counts and the pass rate. Review the captured images and approve them with npm run test:visual:update.';
