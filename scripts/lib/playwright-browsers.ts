import fs from 'fs';
import { logError, logWarn } from './logger';
import { FAST_QUICK_CHECK_BROWSER_REASON, isFastMode } from '../orchestrator/fast-mode';
import { browserLaunchProbeSkips } from './browser-launch-probe';

export type PlaywrightBrowser = 'chromium' | 'firefox' | 'webkit';

export const ALL_PLAYWRIGHT_BROWSERS: readonly PlaywrightBrowser[] = ['chromium', 'firefox', 'webkit'];

export interface PlaywrightConfig {
  enabled: boolean;
  /** Optional loopback-only fixture override; live targets use resolveWebsiteTarget. */
  baseURL?: string;
  /** @deprecated Use browsers[] instead */
  browser?: PlaywrightBrowser;
  browsers?: PlaywrightBrowser[];
  headless: boolean;
}

export interface PlaywrightEngineSkip {
  browser: PlaywrightBrowser;
  reason: string;
}

export interface ClassifiedPlaywrightBrowsers {
  requested: PlaywrightBrowser[];
  executableBrowsers: PlaywrightBrowser[];
  skippedBrowsers: PlaywrightEngineSkip[];
}

/**
 * Compulsory desktop engines for every Playwright suite.
 * Config / env cannot drop Firefox or WebKit. WebKit ≠ iOS Safari;
 * Chromium ≠ Android Chrome. Missing binaries are BLOCKED / NOT_TESTED.
 */
export function resolveCompulsoryPlaywrightBrowsers(): PlaywrightBrowser[] {
  return [...ALL_PLAYWRIGHT_BROWSERS];
}

/**
 * Every Playwright run uses Chromium + Firefox + WebKit.
 * `qa.config.json` `playwright.browsers` must list those three so config
 * matches behavior; a subset is ignored rather than silently shrinking the matrix.
 */
export function resolvePlaywrightBrowsers(_playwright?: PlaywrightConfig): PlaywrightBrowser[] {
  return resolveCompulsoryPlaywrightBrowsers();
}

/**
 * Same compulsory matrix as default E2E. Dedicated `@cross-browser` tagging
 * is documentation only — it is not what enables the three engines.
 */
export function resolveCrossBrowserEngines(): PlaywrightBrowser[] {
  return resolveCompulsoryPlaywrightBrowsers();
}

export function missingPlaywrightEngineReason(browser: PlaywrightBrowser): string {
  return `Playwright browser binary not installed (${browser}) — recorded NOT_TESTED / BLOCKED, not silently skipped`;
}

export function playwrightProjectArgs(browsers: readonly PlaywrightBrowser[]): string[] {
  return browsers.map((browser) => `--project=${browser}`);
}

export function classifyCompulsoryPlaywrightBrowsers(
  requested: readonly PlaywrightBrowser[] = ALL_PLAYWRIGHT_BROWSERS,
  env: NodeJS.ProcessEnv = process.env
): ClassifiedPlaywrightBrowsers {
  const fast = isFastMode(env);
  const unique: PlaywrightBrowser[] = fast ? ['chromium'] : [...requested];
  const skippedBrowsers = unique
    .filter((browser) => !isPlaywrightBrowserInstalled(browser))
    .map((browser) => ({ browser, reason: missingPlaywrightEngineReason(browser) }));
  for (const failed of browserLaunchProbeSkips(env)) {
    if (unique.includes(failed.browser) && !skippedBrowsers.some((row) => row.browser === failed.browser)) {
      skippedBrowsers.push(failed);
    }
  }
  if (fast) {
    skippedBrowsers.push(
      { browser: 'firefox', reason: FAST_QUICK_CHECK_BROWSER_REASON },
      { browser: 'webkit', reason: FAST_QUICK_CHECK_BROWSER_REASON }
    );
  }
  const executableBrowsers = unique.filter(
    (browser) => !skippedBrowsers.some((row) => row.browser === browser)
  );
  return {
    requested: fast ? [...ALL_PLAYWRIGHT_BROWSERS] : unique,
    executableBrowsers,
    skippedBrowsers,
  };
}

/** Intentional `--fast` NOT_TESTED rows do not fail the suite. A missing binary still does. */
export function blockingEngineSkips(skips: readonly PlaywrightEngineSkip[]): PlaywrightEngineSkip[] {
  return skips.filter((row) => row.reason !== FAST_QUICK_CHECK_BROWSER_REASON);
}

export function launchedEnginesPassed(
  exitStatus: number | null | undefined,
  skips: readonly PlaywrightEngineSkip[]
): boolean {
  return (exitStatus ?? 1) === 0 && blockingEngineSkips(skips).length === 0;
}

/** Browsers to install for this process. Full runs install all three engines. */
export function playwrightBrowsersToInstall(env: NodeJS.ProcessEnv = process.env): PlaywrightBrowser[] {
  return isFastMode(env) ? ['chromium'] : [...ALL_PLAYWRIGHT_BROWSERS];
}

/** Missing binaries are errors. `--fast` Firefox/WebKit rows are NOT_TESTED, not a silent omit. */
export function logClassifiedPlaywrightEngines(classified: ClassifiedPlaywrightBrowsers): void {
  const blocking = blockingEngineSkips(classified.skippedBrowsers);
  if (blocking.length > 0) {
    logError(`Playwright engines not runnable: ${blocking.map((row) => `${row.browser} (${row.reason})`).join('; ')}`);
  }
  const noted = classified.skippedBrowsers.filter((row) => row.reason === FAST_QUICK_CHECK_BROWSER_REASON);
  if (noted.length > 0) {
    logWarn(`NOT_TESTED: ${noted.map((row) => `${row.browser} (${row.reason})`).join('; ')}`);
  }
}

export const MISSING_CHROMIUM_UNIT_REASON =
  'REQUIRES_CONFIGURATION / BLOCKED: Playwright Chromium binary is not installed at the resolved browser path. Run npx playwright install chromium. Unit tests do not skip this silently.';

export function isPlaywrightBrowserInstalled(browser: PlaywrightBrowser): boolean {
  try {
    // Lazy require so unit tests do not need a launched browser.
    const playwright = require('@playwright/test') as typeof import('@playwright/test');
    const executable = playwright[browser].executablePath();
    return Boolean(executable && fs.existsSync(executable));
  } catch {
    return false;
  }
}
