import { collectEngineResults } from '../../lib/qa-report/collect-engine-results';
import { historyEvidenceDir, loadExecutionIdentity, type ExecutionIdentity } from '../../lib/qa-report/execution-archive';
import { loadConfig } from '../../lib/load-config';
import path from 'node:path';
import { PATHS } from '../../lib/paths';
import { loadPlaywrightJsonReport } from '../../lib/playwright-results';
import { PLAYWRIGHT_SUITE_NAMES, PLAYWRIGHT_SUITE_OUTPUT_PATHS } from '../../lib/playwright-suites';
import { readJsonIfExists } from '../../discovery/write-json';
import { DEFAULT_PROJECT_ID } from '../platform/project';
import { createExecutionId } from '../platform/observability';
import type { FailureAnalysisSummary } from '../../failures/types';
import { canonicalAttemptsFromEngineResults } from './from-engine';
import { canonicalAttemptsFromAllPlaywrightSuites } from './from-playwright';
import { applyFailureClassifications } from './from-failures';
import { buildCanonicalStore, writeCanonicalStore } from './persist';
import type { CanonicalResultStore, CanonicalRunSummary, CanonicalSourceRun } from './types';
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

export interface SourceFile {
  suite: string;
  path: string;
  startedAt: string | null;
}

export interface SourceRunWindow {
  runId: string;
  /** Null when no execution identity exists for runId: membership cannot be judged. */
  startMs: number | null;
  endMs: number;
}

function isoSeconds(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** A suite belongs to the current run when its own timestamp falls inside the run window. */
export function assignSourceRuns(sources: SourceFile[], window: SourceRunWindow): CanonicalSourceRun[] {
  return sources.map((source) => {
    const at = source.startedAt ? Date.parse(source.startedAt) : Number.NaN;
    if (Number.isNaN(at)) return { ...source, runId: 'unknown run', inCurrentRun: false };
    if (window.startMs == null) return { ...source, runId: window.runId, inCurrentRun: true };
    const inside = at >= window.startMs && at <= window.endMs;
    return {
      ...source,
      runId: inside ? window.runId : `standalone run started ${isoSeconds(at)}`,
      inCurrentRun: inside,
    };
  });
}

/** Window = identity start → end of that run's qa:all (its orchestrator summary), or now while it is still running. */
export function sourceRunWindow(
  runId: string,
  identity: ExecutionIdentity | null,
  orchestrator: { executionId?: string; generatedAt?: string } | null,
  now: Date = new Date()
): SourceRunWindow {
  const startMs = identity?.executionId === runId && identity.startTime ? Date.parse(identity.startTime) : Number.NaN;
  const endMs =
    orchestrator?.executionId === runId && orchestrator.generatedAt ? Date.parse(orchestrator.generatedAt) : Number.NaN;
  return {
    runId,
    startMs: Number.isNaN(startMs) ? null : startMs,
    endMs: Number.isNaN(endMs) ? now.getTime() : endMs,
  };
}

function canonicalSourceFiles(engineSourcesRead: string[]): SourceFile[] {
  const relative = (file: string) => path.relative(PATHS.root, file).replace(/\\/g, '/');
  const playwright = PLAYWRIGHT_SUITE_NAMES.flatMap((suite) => {
    const file = PLAYWRIGHT_SUITE_OUTPUT_PATHS[suite];
    const report = loadPlaywrightJsonReport(file);
    return report ? [{ suite, path: relative(file), startedAt: report.stats?.startTime ?? null }] : [];
  });
  const engines = engineSourcesRead.map((rel) => {
    const summary = readJsonIfExists<{ generatedAt?: string }>(path.join(PATHS.root, rel));
    const suite = path.basename(rel) === 'summary.json' ? path.basename(path.dirname(rel)) : path.basename(rel, '.json');
    return { suite, path: rel, startedAt: summary?.generatedAt ?? null };
  });
  return [...playwright, ...engines];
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
  const sources = assignSourceRuns(
    canonicalSourceFiles(engine.sourcesRead),
    sourceRunWindow(
      store.runId,
      identity,
      readJsonIfExists<{ executionId?: string; generatedAt?: string }>(path.join(PATHS.reports.orchestrator, 'summary.json'))
    )
  );
  const written = writeCanonicalStore(store, {}, { sources });
  return { store, summary: written.summary };
}
