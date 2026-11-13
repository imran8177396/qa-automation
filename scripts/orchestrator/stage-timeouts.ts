/**
 * Per-stage child-process timeouts for qa:all.
 * Sized for slow live sites (pages often 4–6s) and 3-browser Playwright suites.
 * A timed-out stage has its process tree killed and is recorded NOT_RUN (ENV_ISSUE);
 * the pipeline continues.
 *
 * Worst-case wall clock if every stage hits its cap (serial, ignoring page-scan
 * parallelism): sum of STAGE_TIMEOUT_MS ≈ 16 hours. That is an upper bound so a
 * hung child cannot run forever — not a typical runtime. Parallel page-scan
 * (security/seo/content) reduces real elapsed time.
 */

import { loadConfig } from '../lib/load-config';
import { FAST_DEFAULT_STAGE_TIMEOUT_MS, FAST_STAGE_TIMEOUT_MS, isFastMode } from './fast-mode';

const MINUTE = 60_000;

/** Default when a stage key is not listed (45 minutes). */
export const DEFAULT_STAGE_TIMEOUT_MS = 45 * MINUTE;

/**
 * Explicit ceilings per stage key. Playwright suites are generous because
 * navigation + teardown on live sites previously hung (especially responsive).
 */
export const STAGE_TIMEOUT_MS: Readonly<Record<string, number>> = {
  // Preflight took ~35 s locally and about a minute on a slow CI; deps/secrets is a local scan.
  // Raise either through qa.config.json orchestrator.timeouts (minutes) on a slower runner.
  preflight: 2 * MINUTE,
  dependencies: 3 * MINUTE,
  discovery: 45 * MINUTE,
  inventory: 15 * MINUTE,
  intelligence: 10 * MINUTE,
  'coverage-planning': 30 * MINUTE,
  e2e: 120 * MINUTE,
  visual: 75 * MINUTE,
  responsive: 90 * MINUTE,
  'cross-browser': 75 * MINUTE,
  accessibility: 60 * MINUTE,
  api: 20 * MINUTE,
  performance: 40 * MINUTE,
  security: 30 * MINUTE,
  seo: 30 * MINUTE,
  content: 30 * MINUTE,
  'console-network': 30 * MINUTE,
  workflows: 45 * MINUTE,
  smoke: 30 * MINUTE,
  regression: 30 * MINUTE,
  localization: 30 * MINUTE,
  collect: 5 * MINUTE,
  coverage: 20 * MINUTE,
  analyze: 20 * MINUTE,
  retest: 60 * MINUTE,
  allure: 15 * MINUTE,
  'playwright-reports': 10 * MINUTE,
  report: 30 * MINUTE,
};

/** Sum of all configured stage caps (serial worst case), in ms. */
export function totalConfiguredStageTimeoutBudgetMs(
  keys: readonly string[] = Object.keys(STAGE_TIMEOUT_MS)
): number {
  return keys.reduce((sum, key) => sum + timeoutMsForStageKey(key, {}), 0);
}

/** qa.config.json orchestrator.timeouts[key] in minutes, or null. Never throws (tests run without a config). */
export function configuredStageTimeoutMs(key: string): number | null {
  try {
    const minutes = loadConfig().orchestrator?.timeouts?.[key];
    return typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0 ? minutes * MINUTE : null;
  } catch {
    return null;
  }
}

export function timeoutMsForStageKey(key: string, env: NodeJS.ProcessEnv = process.env): number {
  if (isFastMode(env)) {
    const fast = FAST_STAGE_TIMEOUT_MS[key];
    if (typeof fast === 'number' && fast > 0) return fast;
    return FAST_DEFAULT_STAGE_TIMEOUT_MS;
  }
  const fromConfig = configuredStageTimeoutMs(key);
  if (fromConfig != null) return fromConfig;
  const configured = STAGE_TIMEOUT_MS[key];
  if (typeof configured === 'number' && configured > 0) return configured;
  return DEFAULT_STAGE_TIMEOUT_MS;
}

/** Present in a stage reason when results that finished before a timeout were kept. */
export const PARTIAL_RESULTS_MARKER = 'Partial results were kept';

export function stageKeptPartialResults(reason: string | undefined | null): boolean {
  return typeof reason === 'string' && reason.includes(PARTIAL_RESULTS_MARKER);
}

export function formatStageTimeoutReason(key: string, timeoutMs: number, partialKept = false): string {
  const minutes = Math.round(timeoutMs / MINUTE);
  const outcome = partialKept ? 'its process tree was stopped before it finished' : 'its process tree was stopped and no results were produced';
  return `ENV_ISSUE — stage timed out after ${minutes} minute(s) (${timeoutMs}ms); ${outcome}. Recorded NOT_RUN, not a product FAIL.`;
}
