import { chromium, type Browser } from '@playwright/test';
import type { PageMap } from '../discovery/page-map';
import type { DiscoveryResult } from '../discovery/types';
import { isAutoindexTitle } from '../security/autoindex';
import type { QaConfig } from '../types';
import type { ConsoleNetworkFinding, PageObservation } from './types';

const NAVIGATION_TIMEOUT_MS = 30_000;
const SETTLE_TIMEOUT_MS = 5_000;
const MESSAGE_LIMIT = 500;
/** A page with more distinct console errors than this gets one extra summary row (the per-error rows are unchanged). */
export const CONSOLE_ERROR_BUDGET = 5;

export type PageObserver = (url: string) => Promise<PageObservation>;

interface CandidatePage {
  url: string;
  status: number | null;
  error?: string;
  title?: string;
  isAutoindex?: boolean;
  access?: string;
}

function isAnalyzable(page: CandidatePage): boolean {
  if (page.error || page.status == null || page.status >= 400) return false;
  if (page.isAutoindex === true || isAutoindexTitle(page.title ?? '')) return false;
  return true;
}

function requiresSession(page: CandidatePage): boolean {
  return page.access === 'authenticated' || page.access === 'gated';
}

function isThirdParty(url: string, origin: string): boolean {
  try {
    return new URL(url).origin !== origin;
  } catch {
    return true;
  }
}

/** Query strings are often cache-busters (e.g. Next.js `_rsc=`), so the same broken file is keyed without them. */
function resourceKey(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return url;
  }
}

/** Chromium echoes every 4xx/5xx response as this console error; the failed-request rule already records it. */
const MIRRORED_STATUS_MESSAGE = /^Failed to load resource: the server responded with a status of [45]\d\d\b/;

function notRun(page: string, rule: ConsoleNetworkFinding['rule'], detail: string): ConsoleNetworkFinding {
  return { status: 'NOT_RUN', rule, severity: 'info', page, detail, actual: detail };
}

/** Turns one page load into PASS/FAIL findings, or NOT_RUN when the page did not load. */
export function findingsForObservation(observation: PageObservation, origin: string): ConsoleNetworkFinding[] {
  const page = observation.url;
  if (!observation.loaded) {
    const reason = `Page did not load: ${observation.loadError ?? 'unknown error'}`;
    return [notRun(page, 'console-error', reason), notRun(page, 'failed-request', reason)];
  }
  const settleNote = observation.settled
    ? ''
    : ` Page did not reach network idle within ${SETTLE_TIMEOUT_MS / 1000}s; later activity was not observed.`;
  const findings: ConsoleNetworkFinding[] = [];

  const messages = [
    ...new Set(
      observation.consoleErrors
        .map((row) => row.trim().slice(0, MESSAGE_LIMIT))
        .filter((row) => row && !(MIRRORED_STATUS_MESSAGE.test(row) && observation.failedResponses.length > 0))
    ),
  ];
  if (!messages.length) {
    findings.push({
      status: 'PASS',
      rule: 'console-error',
      severity: 'info',
      page,
      detail: `No JS console errors on load.${settleNote}`,
      expected: 'no console errors',
      actual: '0 console errors',
    });
  }
  for (const message of messages) {
    findings.push({
      status: 'FAIL',
      rule: 'console-error',
      severity: 'medium',
      page,
      detail: `JS console error on load.${settleNote}`,
      expected: 'no console errors',
      actual: message,
    });
  }

  if (messages.length > CONSOLE_ERROR_BUDGET) {
    findings.push({
      status: 'FAIL',
      rule: 'console-error-budget',
      severity: 'low',
      page,
      detail: `More than ${CONSOLE_ERROR_BUDGET} distinct JS console errors on load.${settleNote}`,
      expected: `at most ${CONSOLE_ERROR_BUDGET} distinct console errors`,
      actual: `${messages.length} distinct console errors (${observation.consoleErrors.length} messages in total)`,
    });
  }

  const seen = new Set<string>();
  const responses = observation.failedResponses.filter((row) => {
    const key = `${row.status} ${row.method} ${resourceKey(row.url)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!responses.length) {
    findings.push({
      status: 'PASS',
      rule: 'failed-request',
      severity: 'info',
      page,
      detail: `No HTTP 4xx/5xx responses on load.${settleNote}`,
      expected: 'no 4xx/5xx responses',
      actual: '0 failed requests',
    });
  }
  for (const response of responses) {
    const thirdParty = isThirdParty(response.url, origin);
    const severity =
      response.status >= 500 || response.resourceType === 'document' ? 'high' : thirdParty ? 'low' : 'medium';
    findings.push({
      status: 'FAIL',
      rule: 'failed-request',
      severity,
      page,
      selector: resourceKey(response.url),
      detail: `HTTP ${response.status} for a ${response.resourceType} request${thirdParty ? ' (third-party)' : ''}.${settleNote}`,
      expected: 'HTTP status below 400',
      actual: `HTTP ${response.status} ${response.method} ${response.url}`,
    });
  }
  return findings;
}

export async function createPlaywrightObserver(): Promise<{ observe: PageObserver; close: () => Promise<void> }> {
  const browser: Browser = await chromium.launch();
  const observe: PageObserver = async (url) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    const failedResponses: PageObservation['failedResponses'] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (error) => consoleErrors.push(`Uncaught ${error.message}`));
    page.on('response', (response) => {
      if (response.status() < 400) return;
      const request = response.request();
      failedResponses.push({
        url: response.url(),
        method: request.method(),
        status: response.status(),
        resourceType: request.resourceType(),
      });
    });
    try {
      await page.goto(url, { waitUntil: 'load', timeout: NAVIGATION_TIMEOUT_MS });
    } catch (error) {
      await context.close();
      return {
        url,
        loaded: false,
        loadError: error instanceof Error ? error.message.split('\n')[0] : String(error),
        settled: false,
        consoleErrors,
        failedResponses,
      };
    }
    const settled = await page.waitForLoadState('networkidle', { timeout: SETTLE_TIMEOUT_MS }).then(
      () => true,
      () => false
    );
    await context.close();
    return { url, loaded: true, settled, consoleErrors, failedResponses };
  };
  return { observe, close: () => browser.close() };
}

export async function collectConsoleNetworkFindings(input: {
  pageMap: PageMap | null;
  discovery: DiscoveryResult | null;
  config: QaConfig;
  observer?: PageObserver;
}): Promise<{ findings: ConsoleNetworkFinding[]; pagesChecked: number; pagesNotRun: number; target: string | null }> {
  const target = input.pageMap?.seedUrl ?? input.discovery?.seedUrl ?? input.config.urls.website ?? null;
  const candidates: CandidatePage[] = (input.pageMap?.pages ?? input.discovery?.pages ?? []).filter(isAnalyzable);

  if (!target) {
    return {
      findings: [notRun('site-wide', 'target', 'No website URL in page-map, discovery, or qa.config.json.')],
      pagesChecked: 0,
      pagesNotRun: candidates.length,
      target: null,
    };
  }
  let origin: string;
  try {
    origin = new URL(target).origin;
  } catch {
    return {
      findings: [notRun(target, 'target', 'Target URL could not be parsed.')],
      pagesChecked: 0,
      pagesNotRun: candidates.length,
      target,
    };
  }

  const findings: ConsoleNetworkFinding[] = [];
  const maxPages = input.config.consoleNetwork?.maxPages;
  const toCheck: CandidatePage[] = [];
  for (const page of candidates) {
    if (requiresSession(page)) {
      findings.push(notRun(page.url, 'console-error', 'Page requires an authenticated session; opened without one it would not show this page.'));
      findings.push(notRun(page.url, 'failed-request', 'Page requires an authenticated session; opened without one it would not show this page.'));
    } else if (maxPages != null && toCheck.length >= maxPages) {
      findings.push(notRun(page.url, 'console-error', `Beyond consoleNetwork.maxPages (${maxPages}).`));
      findings.push(notRun(page.url, 'failed-request', `Beyond consoleNetwork.maxPages (${maxPages}).`));
    } else {
      toCheck.push(page);
    }
  }

  let observer = input.observer;
  let close: (() => Promise<void>) | null = null;
  if (!observer && toCheck.length) {
    try {
      const created = await createPlaywrightObserver();
      observer = created.observe;
      close = created.close;
    } catch (error) {
      const reason = `Chromium could not launch: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`;
      findings.push(notRun('site-wide', 'browser', reason));
      return { findings, pagesChecked: 0, pagesNotRun: candidates.length, target };
    }
  }

  let pagesChecked = 0;
  try {
    for (const page of toCheck) {
      const observation = await observer!(page.url);
      if (observation.loaded) pagesChecked += 1;
      findings.push(...findingsForObservation(observation, origin));
    }
  } finally {
    if (close) await close();
  }
  return { findings, pagesChecked, pagesNotRun: candidates.length - pagesChecked, target };
}
