import { writeJson, readJsonIfExists } from '../../discovery/write-json';
import { PATHS } from '../../lib/paths';
import { DEFAULT_PROJECT_ID } from '../platform/project';
import { CANONICAL_RESULT_SCHEMA, type CanonicalAttempt, type CanonicalResultStore, type CanonicalRunSummary } from './types';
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
  paths: { results?: string; summary?: string; metrics?: string } = {}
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
