import path from 'path';
import { readJsonIfExists, writeJson } from '../discovery/write-json';
import { PATHS } from './paths';
import type { PlaywrightBrowser, PlaywrightEngineSkip } from './playwright-browsers';

/** Set by qa:all for child stages. Standalone suite runs do not read a probe file. */
export const BROWSER_LAUNCH_PROBE_ENV = 'QA_BROWSER_LAUNCH_PROBE_FILE';

export const BROWSER_LAUNCH_PROBE_FILE = path.join(PATHS.reports.orchestrator, 'browser-launch.json');

export const DEFAULT_BROWSER_LAUNCH_PROBE_TIMEOUT_MS = 30_000;

export interface BrowserLaunchProbeRow {
  browser: PlaywrightBrowser;
  status: 'PASS' | 'FAIL';
  version: string | null;
  durationMs: number;
  reason: string | null;
}

export interface BrowserLaunchProbeReport {
  generatedAt: string;
  executionId: string | null;
  timeoutMs: number;
  note: string;
  browsers: BrowserLaunchProbeRow[];
}

/** Launches the browser, opens about:blank, closes it, and returns the browser version. Throws on failure. */
export type BrowserLauncher = (browser: PlaywrightBrowser, timeoutMs: number) => Promise<string>;

function withTimeout<T>(work: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} did not finish within ${timeoutMs}ms`)), timeoutMs);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

export const launchAndOpenBlankPage: BrowserLauncher = async (browser, timeoutMs) => {
  const playwright = require('@playwright/test') as typeof import('@playwright/test');
  const instance = await playwright[browser].launch({ timeout: timeoutMs });
  try {
    const page = await withTimeout(instance.newPage(), timeoutMs, `${browser} newPage`);
    await page.goto('about:blank', { timeout: timeoutMs });
    return instance.version();
  } finally {
    await instance.close().catch(() => undefined);
  }
};

function firstLine(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? 'unknown error';
}

export function launchProbeSkipReason(row: BrowserLaunchProbeRow): string {
  return `NOT_RUN — browser launch probe failed before tests (environment, not a test result): ${row.reason ?? 'unknown error'}`;
}

export async function probeBrowserLaunches(input: {
  browsers: readonly PlaywrightBrowser[];
  executionId?: string | null;
  timeoutMs?: number;
  launcher?: BrowserLauncher;
  now?: () => number;
}): Promise<BrowserLaunchProbeReport> {
  const timeoutMs = input.timeoutMs ?? DEFAULT_BROWSER_LAUNCH_PROBE_TIMEOUT_MS;
  const launcher = input.launcher ?? launchAndOpenBlankPage;
  const now = input.now ?? Date.now;
  const rows: BrowserLaunchProbeRow[] = [];
  for (const browser of input.browsers) {
    const started = now();
    try {
      const version = await withTimeout(launcher(browser, timeoutMs), timeoutMs * 2, `${browser} launch probe`);
      rows.push({ browser, status: 'PASS', version: version || null, durationMs: now() - started, reason: null });
    } catch (error) {
      rows.push({ browser, status: 'FAIL', version: null, durationMs: now() - started, reason: firstLine(error) });
    }
  }
  return {
    generatedAt: new Date().toISOString(),
    executionId: input.executionId ?? null,
    timeoutMs,
    note: 'Each browser is launched once before tests (launch → about:blank → close). A FAIL browser is not run; its tests are NOT_RUN and are excluded from pass rate and coverage. A crash after a successful probe is not detected here.',
    browsers: rows,
  };
}

export function writeBrowserLaunchProbe(report: BrowserLaunchProbeReport, filePath = BROWSER_LAUNCH_PROBE_FILE): string {
  writeJson(filePath, report);
  return filePath;
}

/** Browsers that failed the qa:all launch probe. Empty when the env var is unset or the file is absent. */
export function browserLaunchProbeSkips(env: NodeJS.ProcessEnv = process.env): PlaywrightEngineSkip[] {
  const filePath = env[BROWSER_LAUNCH_PROBE_ENV];
  if (!filePath) return [];
  const report = readJsonIfExists<BrowserLaunchProbeReport>(filePath);
  return (report?.browsers ?? [])
    .filter((row) => row.status === 'FAIL')
    .map((row) => ({ browser: row.browser, reason: launchProbeSkipReason(row) }));
}
