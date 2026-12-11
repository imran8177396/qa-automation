import path from 'path';
import { writeJson } from './discovery/write-json';
import { PATHS } from './lib/paths';
import { logStep, logSuccess, logWarn } from './lib/logger';
import { collectFailuresWithScans } from './failures/collect';
import {
  buildFailureAnalysisSummary,
  summarizeApplicationConfirmation,
  writeFailureAnalysisReports,
} from './failures/report';
import { buildRecoveryReport, writeRecoveryReport } from './recovery/recover';
import { emptyOwnerCounts } from './failures/owner';
import type { FailureAnalysisSummary, OwnerFailureClass } from './failures/types';
import { rebuildCanonicalResultsFromDisk } from './core/results/collect';

export function analyzeFailures(): FailureAnalysisSummary {
  const { evidence, scans } = collectFailuresWithScans();
  const summary = buildFailureAnalysisSummary(evidence, scans);
  writeFailureAnalysisReports(summary, PATHS.reports.failures);
  writeRecoveryReport(buildRecoveryReport(summary.failures));
  try {
    rebuildCanonicalResultsFromDisk();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Canonical rebuild failed: ${message}. Canonical data is UNAVAILABLE.`);
    summary.canonical = { status: 'UNAVAILABLE', reason: `Canonical rebuild failed: ${message}` };
    writeJson(path.join(PATHS.reports.failures, 'summary.json'), summary);
  }
  return summary;
}

function main(): void {
  logStep('Failure analysis');
  const summary = analyzeFailures();
  if (summary.totalFailures === 0) {
    logSuccess('No failed executions to classify (NOTHING_TO_ANALYZE).');
    return;
  }
  const byOwner = summary.byOwnerClass ?? emptyOwnerCounts();
  const confirmation = summary.applicationConfirmation ?? summarizeApplicationConfirmation(summary.failures);
  const ownerSummary = (Object.entries(byOwner) as Array<[OwnerFailureClass, number]>)
    .filter(([, count]) => count > 0)
    .map(([label, count]) =>
      label === 'APPLICATION'
        ? `${label}=${count} (confirmed ${confirmation.confirmed}, unconfirmed ${confirmation.unconfirmed})`
        : `${label}=${count}`
    )
    .join(', ');
  if (summary.missingBaselineNotice) logWarn(summary.missingBaselineNotice);
  if (summary.baselineMissingCount) logWarn(`${summary.baselineMissingCount} missing-baseline result(s) are BASELINE_MISSING (informational, not counted as failures).`);
  logWarn(
    `${summary.headlineFailures ?? summary.totalFailures} failure(s) classified (${ownerSummary || 'see report'}) — original FAIL preserved. See reports/failures/`
  );
}

if (require.main === module) {
  main();
}
