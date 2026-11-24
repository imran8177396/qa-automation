import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, type Browser } from '@playwright/test';
import { isPlaywrightBrowserInstalled, MISSING_CHROMIUM_UNIT_REASON } from '../lib/playwright-browsers';
import { SLOW_LOAD_NOTE_MS, SLOW_NETWORK, isBlockableThirdParty, judgeBlockedThirdParty, judgeSlowLoad } from './degraded-conditions';

test('a heading that appears with no uncaught error passes', () => {
  const verdict = judgeSlowLoad({ headingVisible: true, pageErrors: [], elapsedMs: 5_000 });
  assert.equal(verdict.status, 'PASS');
  assert.deepEqual(verdict.notes, []);
});

test('a slow but successful load passes and is only noted', () => {
  const verdict = judgeSlowLoad({ headingVisible: true, pageErrors: [], elapsedMs: SLOW_LOAD_NOTE_MS + 5_000 });
  assert.equal(verdict.status, 'PASS');
  assert.equal(verdict.notes.length, 1);
  assert.match(verdict.notes[0]!, /Heading took 35s/);
});

test('no heading fails and names the connection profile', () => {
  const verdict = judgeSlowLoad({ headingVisible: false, pageErrors: [], elapsedMs: 60_000 });
  assert.equal(verdict.status, 'FAIL');
  assert.match(verdict.detail, /no heading became visible within 60s/);
  assert.match(verdict.detail, /400 kbps/);
});

test('an uncaught page error fails even when the heading is visible', () => {
  const verdict = judgeSlowLoad({ headingVisible: true, pageErrors: ['x is not defined'], elapsedMs: 3_000 });
  assert.equal(verdict.status, 'FAIL');
  assert.match(verdict.detail, /x is not defined/);
});

test('Chromium accepts the slow-network profile through CDP', { timeout: 90000 }, async () => {
  assert.ok(isPlaywrightBrowserInstalled('chromium'), MISSING_CHROMIUM_UNIT_REASON);
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({ timeout: 30000 });
    const page = await browser.newPage();
    const client = await page.context().newCDPSession(page);
    await client.send('Network.enable');
    await client.send('Network.emulateNetworkConditions', {
      offline: false,
      downloadThroughput: SLOW_NETWORK.downloadThroughput,
      uploadThroughput: SLOW_NETWORK.uploadThroughput,
      latency: SLOW_NETWORK.latency,
    });
    await page.setContent('<p>ok</p>');
    assert.equal(await page.locator('p').textContent(), 'ok');
  } finally {
    await browser?.close();
  }
});

test('isBlockableThirdParty() blocks scripts and data calls to other sites only', () => {
  const page = 'https://www.example.test/home';
  assert.equal(isBlockableThirdParty('script', 'https://cdn.tracker.test/t.js', page), true);
  assert.equal(isBlockableThirdParty('fetch', 'https://api.other.test/x', page), true);
  assert.equal(isBlockableThirdParty('script', 'https://example.test/app.js', page), false);
  assert.equal(isBlockableThirdParty('script', 'https://static.example.test/app.js', page), false);
  assert.equal(isBlockableThirdParty('image', 'https://cdn.tracker.test/p.png', page), false);
  assert.equal(isBlockableThirdParty('script', 'not a url', page), false);
});

test('blocking third parties: no requests is NOT_APPLICABLE, never PASS', () => {
  const verdict = judgeBlockedThirdParty({ headingVisible: true, baselineErrors: [], blockedErrors: [], blockedRequests: 0 });
  assert.equal(verdict.status, 'NOT_APPLICABLE');
});

test('blocking third parties: a still-rendering page with no new error passes', () => {
  const verdict = judgeBlockedThirdParty({ headingVisible: true, baselineErrors: ['old'], blockedErrors: ['old'], blockedRequests: 4 });
  assert.equal(verdict.status, 'PASS');
  assert.match(verdict.detail, /4 third-party/);
});

test('blocking third parties: a missing heading or a newly introduced error fails; an error that was already there does not', () => {
  assert.equal(judgeBlockedThirdParty({ headingVisible: false, baselineErrors: [], blockedErrors: [], blockedRequests: 2 }).status, 'FAIL');
  const introduced = judgeBlockedThirdParty({ headingVisible: true, baselineErrors: ['old'], blockedErrors: ['old', 'gtag is not defined'], blockedRequests: 2 });
  assert.equal(introduced.status, 'FAIL');
  assert.match(introduced.detail, /gtag is not defined/);
});
