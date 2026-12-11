import { logSuccess, logWarn } from '../lib/logger';
import { buildEnterpriseReportModel } from '../lib/qa-report/enterprise-model';
import { configuredKeepRuns, writeRunSummary } from '../lib/qa-report/run-history';
import { isFastMode } from './fast-mode';

/**
 * qa:all post-run hook. Appends this run's compact summary to reports/history so the next report's §3.8 trend has a
 * baseline. A --fast quick check is not a full run and is not recorded. Never throws: history must not fail a run.
 */
export function recordRunHistory(): void {
  if (isFastMode()) {
    logWarn('Run history: --fast quick check is not a full run, so it was not recorded.');
    return;
  }
  try {
    const { runSummary } = buildEnterpriseReportModel();
    const result = writeRunSummary(runSummary, { keepRuns: configuredKeepRuns() });
    if (result.file) {
      logSuccess(`Run history: ${result.file}${result.pruned.length > 0 ? ` (pruned ${result.pruned.length} oldest run(s))` : ''}`);
    } else {
      logWarn(`Run history not written: ${result.skippedReason ?? 'unknown reason'}`);
    }
  } catch (error) {
    logWarn(`Run history was not written: ${error instanceof Error ? error.message : String(error)}`);
  }
}
