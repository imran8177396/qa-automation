import fs from 'node:fs';
import path from 'node:path';
import { writeJson, readJsonIfExists } from '../../discovery/write-json';
import { PATHS } from '../../lib/paths';
import { PLAYWRIGHT_SUITE_OUTPUT_PATHS } from '../../lib/playwright-suites';
import { reportPathUnder } from '../../orchestrator/stage-outcome';
import type { OrchestratorSummary } from '../../orchestrator/types';
import type { FailureAnalysisSummary } from '../../failures/types';
import { DEFAULT_PROJECT_ID } from '../platform/project';
import {
  CANONICAL_RESULT_SCHEMA,
  type CanonicalAttempt,
  type CanonicalResultStore,
  type CanonicalRunSummary,
  type CanonicalSourceRun,
} from './types';
import { insertAttempt, attemptsFromStore } from './constraints';
import { finalizeAllTestCases } from './outcome';
import { summarizeCanonicalOutcomes } from './summary';
import { casesFromCanonical, computeRunMetrics } from '../../metrics/calculate';

export function buildCanonicalStore(input: {
  attempts: CanonicalAttempt[];
  projectId?: string;
  environmentId?: string;
  runId?: string;
  targetUrl?: string;
  generatedAt?: string;
}): CanonicalResultStore {
  const map = new Map<string, CanonicalAttempt>();
  for (const attempt of input.attempts) {
    insertAttempt(map, attempt);
  }
  const attempts = attemptsFromStore(map);
  const first = attempts[0];
  const runId = input.runId ?? first?.runId ?? '';
  const projectId = input.projectId ?? first?.projectId ?? DEFAULT_PROJECT_ID;
  const environmentId = input.environmentId ?? first?.environmentId ?? 'development';
  const targetUrl = input.targetUrl ?? first?.targetUrl ?? '';
  return {
    schema: CANONICAL_RESULT_SCHEMA,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    projectId,
    environmentId,
    runId,
    targetUrl,
    attempts,
    outcomes: finalizeAllTestCases(attempts),
  };
}

export function writeCanonicalStore(
  store: CanonicalResultStore,
  paths: { results?: string; summary?: string; metrics?: string } = {},
  extras: { sources?: CanonicalSourceRun[] } = {}
): { resultsPath: string; summaryPath: string; summary: CanonicalRunSummary } {
  const resultsPath = paths.results ?? PATHS.canonicalResultsFile;
  const summaryPath = paths.summary ?? PATHS.canonicalSummaryFile;
  const metrics = computeRunMetrics({
    cases: casesFromCanonical(store.attempts, store.outcomes),
    attemptTotal: store.attempts.length,
  });
  const summary = summarizeCanonicalOutcomes({
    generatedAt: store.generatedAt,
    projectId: store.projectId,
    environmentId: store.environmentId,
    runId: store.runId,
    targetUrl: store.targetUrl,
    attemptCount: store.attempts.length,
    outcomes: store.outcomes,
  });
  summary.byStatus = metrics.categories;
  summary.testCaseCount = metrics.uniqueTestCases;
  summary.attemptCount = metrics.attemptCount;
  summary.passedCount = metrics.categories.PASSED;
  summary.failedProductCount = metrics.categories.FAILED_PRODUCT;
  summary.errorAutomationCount = metrics.categories.ERROR_AUTOMATION;
  summary.errorEnvironmentCount = metrics.categories.ERROR_ENVIRONMENT;
  summary.blockedCount = metrics.categories.BLOCKED;
  summary.skippedCount = metrics.categories.SKIPPED;
  summary.notApplicableCount = metrics.categories.NOT_APPLICABLE;
  summary.notExecutedCount = metrics.categories.NOT_EXECUTED;
  summary.needsReviewCount = metrics.categories.NEEDS_REVIEW;
  summary.executedCount =
    metrics.categories.PASSED +
    metrics.categories.FAILED_PRODUCT +
    metrics.categories.ERROR_AUTOMATION +
    metrics.categories.ERROR_ENVIRONMENT +
    metrics.categories.NEEDS_REVIEW;
  summary.productPassRatePercent = metrics.productPassRate.percent;
  summary.productPassRateNumerator = metrics.productPassRate.numerator;
  summary.productPassRateDenominator = metrics.productPassRate.denominator;
  summary.metrics = {
    productPassRate: metrics.productPassRate,
    productExecutionCoverage: metrics.productExecutionCoverage,
    environmentFailureRate: metrics.environmentFailureRate,
    flakyTestRate: metrics.flakyTestRate,
    requirementCoverage: metrics.requirementCoverage,
  };
  if (extras.sources) summary.sources = extras.sources;
  writeJson(resultsPath, store);
  writeJson(summaryPath, summary);
  if (paths.metrics) writeJson(paths.metrics, metrics);
  else if (!paths.results && !paths.summary) writeJson(PATHS.metricsFile, metrics);
  return { resultsPath, summaryPath, summary };
}

export function readCanonicalStore(filePath = PATHS.canonicalResultsFile): CanonicalResultStore | null {
  const raw = readJsonIfExists<CanonicalResultStore>(filePath);
  if (!raw || raw.schema !== CANONICAL_RESULT_SCHEMA || !Array.isArray(raw.attempts)) return null;
  return raw;
}

export function readCanonicalSummary(filePath = PATHS.canonicalSummaryFile): CanonicalRunSummary | null {
  const raw = readJsonIfExists<CanonicalRunSummary>(filePath);
  if (!raw || raw.schema !== CANONICAL_RESULT_SCHEMA || !raw.byStatus) return null;
  return raw;
}

/** One visible line naming every suite that is not from the summary's run, or null when all are. */
export function canonicalMixedRunsLine(summary: Pick<CanonicalRunSummary, 'sources'> | null): string | null {
  const foreign = (summary?.sources ?? []).filter((source) => !source.inCurrentRun);
  if (foreign.length === 0) return null;
  return `MIXED RUNS: ${foreign.map((source) => `${source.suite} from ${source.runId}`).join(', ')}`;
}

/**
 * Why the canonical summary must not be used for the current run, or null when it may.
 * Inputs are the Playwright results files only: reports written after the rebuild are always newer.
 */
export function canonicalUnavailableReason(
  summary: CanonicalRunSummary | null,
  options: { reportsRoot?: string; executionId?: string | null } = {}
): string | null {
  const reportsRoot = options.reportsRoot ?? PATHS.reports.root;
  const at = reportPathUnder(reportsRoot);
  const executionId = options.executionId?.trim() || null;
  const orchestrator = readJsonIfExists<OrchestratorSummary>(path.join(reportsRoot, 'orchestrator', 'summary.json'));
  if (
    orchestrator?.canonical?.status === 'UNAVAILABLE' &&
    (!executionId || !orchestrator.executionId || orchestrator.executionId === executionId)
  ) {
    return orchestrator.canonical.reason ?? 'Canonical rebuild failed';
  }
  const failures = readJsonIfExists<Pick<FailureAnalysisSummary, 'generatedAt' | 'canonical'>>(
    path.join(reportsRoot, 'failures', 'summary.json')
  );
  if (
    failures?.canonical?.status === 'UNAVAILABLE' &&
    (!summary || Date.parse(failures.generatedAt) >= Date.parse(summary.generatedAt))
  ) {
    return failures.canonical.reason;
  }
  if (!summary) return 'canonical-summary.json is missing';
  if (executionId && summary.runId && summary.runId !== executionId) {
    return `canonical-summary.json belongs to run ${summary.runId}, not the current run ${executionId}`;
  }
  const builtAt = Date.parse(summary.generatedAt);
  if (Number.isNaN(builtAt)) return 'canonical-summary.json has no valid generatedAt';
  for (const input of Object.values(PLAYWRIGHT_SUITE_OUTPUT_PATHS).map(at)) {
    if (!fs.existsSync(input)) continue;
    const writtenAt = fs.statSync(input).mtime;
    if (writtenAt.getTime() > builtAt) {
      return `canonical-summary.json (built ${summary.generatedAt}) is older than ${path.relative(reportsRoot, input)} (written ${writtenAt.toISOString()})`;
    }
  }
  return null;
}
