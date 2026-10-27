import { collectEngineResults } from '../../lib/qa-report/collect-engine-results';
import { historyEvidenceDir, loadExecutionIdentity } from '../../lib/qa-report/execution-archive';
import { loadConfig } from '../../lib/load-config';
import path from 'node:path';
import { PATHS } from '../../lib/paths';
import { readJsonIfExists } from '../../discovery/write-json';
import { DEFAULT_PROJECT_ID } from '../platform/project';
import { createExecutionId } from '../platform/observability';
import type { FailureAnalysisSummary } from '../../failures/types';
import { canonicalAttemptsFromEngineResults } from './from-engine';
import { canonicalAttemptsFromAllPlaywrightSuites } from './from-playwright';
import { applyFailureClassifications } from './from-failures';
import { buildCanonicalStore, writeCanonicalStore } from './persist';
import type { CanonicalResultStore, CanonicalRunSummary } from './types';
import { buildTargetPolicy, executionBelongsToProject } from '../target-policy/policy';
import type { TargetPolicy } from '../target-policy/types';

export interface RebuildCanonicalResultsInput {
  projectId?: string;
  environmentId?: string;
  runId?: string;
  targetUrl?: string;
}

function defaultsFromDisk(input: RebuildCanonicalResultsInput): Required<RebuildCanonicalResultsInput> {
  const identity = loadExecutionIdentity();
  const config = loadConfig();
  return {
    projectId: input.projectId ?? config.project?.id ?? DEFAULT_PROJECT_ID,
    environmentId: input.environmentId ?? config.environment?.active ?? 'development',
    runId: input.runId ?? identity?.executionId ?? '',
    targetUrl: input.targetUrl ?? identity?.baseUrl ?? config.urls?.website ?? '',
  };
}

/**
 * Build the canonical store from existing engine + Playwright artifacts.
 * Does not re-run tests. Does not invent PASS.
 */
export function rebuildCanonicalResultsFromDisk(
  input: RebuildCanonicalResultsInput = {}
): { store: CanonicalResultStore; summary: CanonicalRunSummary } {
  const defaults = defaultsFromDisk(input);
  if (!defaults.runId) defaults.runId = createExecutionId();
  const config = loadConfig();
  let policy: TargetPolicy | null = null;
  if (defaults.targetUrl.trim()) {
    try {
      policy = buildTargetPolicy({
        projectId: defaults.projectId,
        environmentName: defaults.environmentId,
        baseUrl: defaults.targetUrl,
        profile: config.targetPolicy?.profile,
        config: config.targetPolicy,
      });
    } catch {
      policy = null;
    }
  }
  const engine = collectEngineResults();
  const fromEngines = canonicalAttemptsFromEngineResults(engine.results, defaults).filter((attempt) => {
    if (!policy) return true;
    return executionBelongsToProject(
      {
        projectId: attempt.projectId,
        environmentId: attempt.environmentId,
        runId: attempt.runId,
        targetUrl: attempt.targetUrl,
        title: attempt.sourceTitle,
        errorMessage: null,
      },
      policy
    ).include;
  });
  const identity = loadExecutionIdentity();
  const evidenceDir =
    identity?.folderPath && identity.executionId === defaults.runId ? historyEvidenceDir(identity.folderPath) : null;
  const fromPlaywright = canonicalAttemptsFromAllPlaywrightSuites(defaults, policy, { evidenceDir });
  const combined = [...fromPlaywright, ...fromEngines];
  const failures = readJsonIfExists<FailureAnalysisSummary>(path.join(PATHS.reports.failures, 'summary.json'));
  const classified = applyFailureClassifications(combined, failures?.failures ?? []);
  const store = buildCanonicalStore({
    attempts: classified,
    projectId: defaults.projectId,
    environmentId: defaults.environmentId,
    runId: defaults.runId || classified[0]?.runId,
    targetUrl: defaults.targetUrl,
  });
  const written = writeCanonicalStore(store);
  return { store, summary: written.summary };
}
