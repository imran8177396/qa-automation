import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DiscoveryResult } from '../discovery/types';
import type { QaConfig } from '../types';
import { CONSOLE_ERROR_BUDGET, collectConsoleNetworkFindings, findingsForObservation, type PageObserver } from './collect';
import { buildConsoleNetworkSummary } from './findings';
import type { PageObservation } from './types';

const ORIGIN = 'https://example.test';

function observation(partial: Partial<PageObservation> = {}): PageObservation {
  return { url: `${ORIGIN}/`, loaded: true, settled: true, consoleErrors: [], failedResponses: [], ...partial };
}

function discovery(pages: Array<Record<string, unknown>>): DiscoveryResult {
  return { seedUrl: `${ORIGIN}/`, pages } as unknown as DiscoveryResult;
}

const config = { urls: { website: `${ORIGIN}/` } } as unknown as QaConfig;

describe('console-network findings', () => {
  it('adds one low-severity budget row only when a page has more than the allowed distinct console errors', () => {
    const within = findingsForObservation(
      observation({ consoleErrors: Array.from({ length: CONSOLE_ERROR_BUDGET }, (_, i) => `error ${i}`) }),
      ORIGIN
    );
    assert.equal(within.some((row) => row.rule === 'console-error-budget'), false);

    const over = findingsForObservation(
      observation({
        consoleErrors: [
          ...Array.from({ length: CONSOLE_ERROR_BUDGET + 1 }, (_, i) => `error ${i}`),
          'error 0',
          'error 0',
        ],
      }),
      ORIGIN
    );
    const budget = over.filter((row) => row.rule === 'console-error-budget');
    assert.equal(budget.length, 1);
    assert.equal(budget[0]!.status, 'FAIL');
    assert.equal(budget[0]!.severity, 'low');
    assert.match(budget[0]!.actual ?? '', /6 distinct console errors \(8 messages in total\)/);
    assert.equal(over.filter((row) => row.rule === 'console-error').length, CONSOLE_ERROR_BUDGET + 1);
  });

  it('passes a clean page on both rules', () => {
    const findings = findingsForObservation(observation(), ORIGIN);
    assert.deepEqual(
      findings.map((row) => `${row.rule}:${row.status}`),
      ['console-error:PASS', 'failed-request:PASS']
    );
  });

  it('fails once per distinct console error and per distinct 4xx/5xx response', () => {
    const findings = findingsForObservation(
      observation({
        consoleErrors: ['Uncaught TypeError: x is undefined', 'Uncaught TypeError: x is undefined', 'Failed to load'],
        failedResponses: [
          { url: `${ORIGIN}/img/a.png`, method: 'GET', status: 404, resourceType: 'image' },
          { url: `${ORIGIN}/img/a.png`, method: 'GET', status: 404, resourceType: 'image' },
          { url: `${ORIGIN}/api/x`, method: 'GET', status: 500, resourceType: 'fetch' },
          { url: 'https://cdn.other.test/t.js', method: 'GET', status: 403, resourceType: 'script' },
        ],
      }),
      ORIGIN
    );
    const fails = findings.filter((row) => row.status === 'FAIL');
    assert.equal(fails.filter((row) => row.rule === 'console-error').length, 2);
    const requests = fails.filter((row) => row.rule === 'failed-request');
    assert.equal(requests.length, 3);
    assert.equal(requests[0]!.selector, `${ORIGIN}/img/a.png`);
    assert.equal(requests[0]!.severity, 'medium');
    assert.equal(requests[1]!.severity, 'high', '5xx is high');
    assert.equal(requests[2]!.severity, 'low', 'third-party 4xx is low');
    assert.match(requests[2]!.detail, /third-party/);
    assert.equal(findings.some((row) => row.status === 'PASS'), false);
  });

  it('keys a failing URL without its cache-buster query and drops console lines that only mirror a recorded 4xx/5xx', () => {
    const findings = findingsForObservation(
      observation({
        consoleErrors: ['Failed to load resource: the server responded with a status of 404 ()', 'Real script error'],
        failedResponses: [
          { url: `${ORIGIN}/a/__next.a.txt?_rsc=abc`, method: 'GET', status: 404, resourceType: 'fetch' },
          { url: `${ORIGIN}/a/__next.a.txt?_rsc=xyz`, method: 'GET', status: 404, resourceType: 'fetch' },
        ],
      }),
      ORIGIN
    );
    const requests = findings.filter((row) => row.rule === 'failed-request');
    assert.equal(requests.length, 1);
    assert.equal(requests[0]!.selector, `${ORIGIN}/a/__next.a.txt`);
    assert.match(requests[0]!.actual ?? '', /_rsc=abc/);
    const consoleRows = findings.filter((row) => row.rule === 'console-error');
    assert.deepEqual(consoleRows.map((row) => row.actual), ['Real script error']);
  });

  it('keeps a "Failed to load resource" console error when no 4xx/5xx response was recorded', () => {
    const findings = findingsForObservation(
      observation({ consoleErrors: ['Failed to load resource: the server responded with a status of 404 ()'] }),
      ORIGIN
    );
    assert.equal(findings.find((row) => row.rule === 'console-error')?.status, 'FAIL');
  });

  it('marks a page that did not load NOT_RUN, never PASS', () => {
    const findings = findingsForObservation(observation({ loaded: false, loadError: 'net::ERR_TIMED_OUT' }), ORIGIN);
    assert.deepEqual(findings.map((row) => row.status), ['NOT_RUN', 'NOT_RUN']);
    assert.match(findings[0]!.detail, /ERR_TIMED_OUT/);
  });

  it('skips error, autoindex, and session-only pages; respects maxPages as NOT_RUN', async () => {
    const visited: string[] = [];
    const observer: PageObserver = async (url) => {
      visited.push(url);
      return observation({ url });
    };
    const result = await collectConsoleNetworkFindings({
      pageMap: null,
      discovery: discovery([
        { url: `${ORIGIN}/`, status: 200 },
        { url: `${ORIGIN}/a`, status: 200 },
        { url: `${ORIGIN}/b`, status: 200 },
        { url: `${ORIGIN}/missing`, status: 404 },
        { url: `${ORIGIN}/account`, status: 200, access: 'authenticated' },
      ]),
      config: { ...config, consoleNetwork: { maxPages: 2 } } as QaConfig,
      observer,
    });
    assert.deepEqual(visited, [`${ORIGIN}/`, `${ORIGIN}/a`]);
    assert.equal(result.pagesChecked, 2);
    assert.equal(result.pagesNotRun, 2);
    const notRun = result.findings.filter((row) => row.status === 'NOT_RUN');
    assert.ok(notRun.some((row) => row.page === `${ORIGIN}/account` && /authenticated session/.test(row.detail)));
    assert.ok(notRun.some((row) => row.page === `${ORIGIN}/b` && /maxPages/.test(row.detail)));
  });

  it('summary is NOT_RUN when no page was checked, FAIL on any FAIL, PASS otherwise', () => {
    const none = buildConsoleNetworkSummary({ target: null, findings: [], pagesChecked: 0, pagesNotRun: 0 });
    assert.equal(none.status, 'NOT_RUN');
    assert.equal(none.passed, false);
    const clean = buildConsoleNetworkSummary({
      target: ORIGIN,
      findings: findingsForObservation(observation(), ORIGIN),
      pagesChecked: 1,
      pagesNotRun: 0,
    });
    assert.equal(clean.status, 'PASS');
    const failing = buildConsoleNetworkSummary({
      target: ORIGIN,
      findings: findingsForObservation(observation({ consoleErrors: ['boom'] }), ORIGIN),
      pagesChecked: 1,
      pagesNotRun: 0,
    });
    assert.equal(failing.status, 'FAIL');
    assert.equal(failing.failCount, 1);
  });
});
