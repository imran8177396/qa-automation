/**
 * Explicit `--fast` quick check. Never the default.
 *
 * `run-qa.cmd <url>` and `npm run qa:all` stay the full pipeline
 * (Chromium + Firefox + WebKit, full stage ceilings, retest still runs).
 * `--fast` is opt-in. It sets `QA_FAST=1` for child processes and labels
 * the run as a quick check, not a complete run.
 *
 * Documented ceilings (only when `QA_FAST=1`):
 * - Per test: 45s. Expect: 10s. Action: 10s. Navigation: 20s.
 * - Accessibility whole-suite cap: 18 minutes (full run uses 50 minutes,
 *   under the 60-minute stage cap, so the results file can be written).
 * - Stage caps: see FAST_STAGE_TIMEOUT_MS. A stage that still hits its cap
 *   is FAIL (timeout) and the pipeline continues.
 * - Browsers: Chromium only. Firefox and WebKit are NOT_TESTED.
 * - Retest: not executed. Original failure records stay as they are.
 */

export const QA_FAST_ENV = 'QA_FAST';

export const FAST_QUICK_CHECK_BROWSER_REASON = '--fast quick check runs Chromium only';

export const FAST_RETEST_REASON = '--fast does not re-run failures';

/** Shown on the stage row and in the retest summary. Includes the status word. */
export function fastRetestRecordReason(): string {
  return `NOT_TESTED: ${FAST_RETEST_REASON}`;
}

const MINUTE = 60_000;

/**
 * Shorter stage ceilings for `--fast` only.
 * Full-run ceilings stay in STAGE_TIMEOUT_MS.
 */
export const FAST_STAGE_TIMEOUT_MS: Readonly<Record<string, number>> = {
  preflight: 8 * MINUTE,
  dependencies: 8 * MINUTE,
  discovery: 20 * MINUTE,
  inventory: 8 * MINUTE,
  'coverage-planning': 12 * MINUTE,
  e2e: 25 * MINUTE,
  visual: 20 * MINUTE,
  responsive: 25 * MINUTE,
  'cross-browser': 15 * MINUTE,
  accessibility: 20 * MINUTE,
  api: 8 * MINUTE,
  performance: 15 * MINUTE,
  security: 12 * MINUTE,
  seo: 12 * MINUTE,
  content: 12 * MINUTE,
  workflows: 15 * MINUTE,
  smoke: 12 * MINUTE,
  regression: 12 * MINUTE,
  localization: 12 * MINUTE,
  collect: 3 * MINUTE,
  coverage: 8 * MINUTE,
  analyze: 8 * MINUTE,
  retest: 2 * MINUTE,
  allure: 8 * MINUTE,
  'playwright-reports': 5 * MINUTE,
  report: 12 * MINUTE,
};

/** Fallback when a stage key is missing from FAST_STAGE_TIMEOUT_MS. */
export const FAST_DEFAULT_STAGE_TIMEOUT_MS = 12 * MINUTE;

export interface PlaywrightLimitSet {
  testTimeoutMs: number;
  expectTimeoutMs: number;
  actionTimeoutMs: number;
  navigationTimeoutMs: number;
}

/** Per-test waits used only when QA_FAST=1. */
export const FAST_PLAYWRIGHT_LIMITS: PlaywrightLimitSet = {
  testTimeoutMs: 45_000,
  expectTimeoutMs: 10_000,
  actionTimeoutMs: 10_000,
  navigationTimeoutMs: 20_000,
};

/**
 * Accessibility whole-suite cap.
 * Full: 50 minutes, under the 60-minute stage cap, so Playwright can write
 * results.json instead of being killed with no file.
 * Fast: 18 minutes, under the 20-minute fast accessibility stage cap.
 */
export function accessibilityGlobalTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  return isFastMode(env) ? 18 * MINUTE : 50 * MINUTE;
}

export function isFastMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[QA_FAST_ENV] === '1';
}

/** Set or clear QA_FAST from the explicit `--fast` flag. Does not invent the flag. */
export function syncFastModeEnv(fast: boolean, env: NodeJS.ProcessEnv): void {
  if (fast) env[QA_FAST_ENV] = '1';
  else delete env[QA_FAST_ENV];
}

export function activePlaywrightLimits(
  full: PlaywrightLimitSet,
  env: NodeJS.ProcessEnv = process.env
): PlaywrightLimitSet {
  return isFastMode(env) ? FAST_PLAYWRIGHT_LIMITS : full;
}

export type FastBrowserName = 'chromium' | 'firefox' | 'webkit';

export interface FastRunPlan {
  fast: boolean;
  /** Browsers this run actually launches. */
  browsersToLaunch: FastBrowserName[];
  /** Engines recorded NOT_TESTED. Empty on a full run. */
  browsersNotTested: Array<{ browser: FastBrowserName; status: 'NOT_TESTED'; reason: string }>;
  retest: {
    execute: boolean;
    status: 'RUN' | 'NOT_TESTED';
    reason: string | null;
  };
}

const ALL_BROWSERS: FastBrowserName[] = ['chromium', 'firefox', 'webkit'];

/**
 * Pure plan for unit tests and the orchestrator.
 * Full mode does not set chromium-only or the retest skip.
 */
export function resolveFastRunPlan(fast: boolean): FastRunPlan {
  if (!fast) {
    return {
      fast: false,
      browsersToLaunch: [...ALL_BROWSERS],
      browsersNotTested: [],
      retest: { execute: true, status: 'RUN', reason: null },
    };
  }
  return {
    fast: true,
    browsersToLaunch: ['chromium'],
    browsersNotTested: [
      { browser: 'firefox', status: 'NOT_TESTED', reason: FAST_QUICK_CHECK_BROWSER_REASON },
      { browser: 'webkit', status: 'NOT_TESTED', reason: FAST_QUICK_CHECK_BROWSER_REASON },
    ],
    retest: {
      execute: false,
      status: 'NOT_TESTED',
      reason: fastRetestRecordReason(),
    },
  };
}

export function quickCheckNotTestedLines(): string[] {
  return [
    `Firefox — NOT_TESTED: ${FAST_QUICK_CHECK_BROWSER_REASON}`,
    `WebKit — NOT_TESTED: ${FAST_QUICK_CHECK_BROWSER_REASON}`,
    `Retest — ${fastRetestRecordReason()}`,
  ];
}

export function renderQuickCheckNotice(): string {
  return [
    'QUICK CHECK — not a full run.',
    'This is not complete testing.',
    'Not tested:',
    ...quickCheckNotTestedLines().map((line) => `- ${line}`),
    'Still run: discovery, inventory, Chromium UI/e2e/visual/responsive/accessibility, security, SEO, content, workflows, smoke (when enabled), JMeter liveness, coverage, failure analysis, and the final report.',
    'API stays REQUIRES_CONFIGURATION when no API URL is set.',
  ].join('\n');
}

export function renderRunQaLastRunText(input: {
  url: string;
  fast: boolean;
  overall: string;
  wrapperExit: number;
}): string {
  const lines = [
    input.fast ? 'QUICK CHECK — not a full run' : 'FULL RUN',
    `Target: ${input.url || '(none)'}`,
    `Overall: ${input.overall}`,
    `Exit: ${input.wrapperExit}`,
  ];
  if (input.fast) {
    lines.push('Not a complete run.');
    lines.push(...quickCheckNotTestedLines());
  }
  return `${lines.join('\n')}\n`;
}
