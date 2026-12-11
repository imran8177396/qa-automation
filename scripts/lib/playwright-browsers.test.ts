import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { BROWSER_LAUNCH_PROBE_ENV } from './browser-launch-probe';
import {
  ALL_PLAYWRIGHT_BROWSERS,
  blockingEngineSkips,
  classifyCompulsoryPlaywrightBrowsers,
  isPlaywrightBrowserInstalled,
  MISSING_CHROMIUM_UNIT_REASON,
  missingPlaywrightEngineReason,
  playwrightProjectArgs,
  resolveCompulsoryPlaywrightBrowsers,
  resolveCrossBrowserEngines,
  resolvePlaywrightBrowsers,
} from './playwright-browsers';

describe('compulsory Playwright browsers', () => {
  it('always returns chromium, firefox, and webkit even when config lists chromium only', () => {
    assert.deepEqual(resolvePlaywrightBrowsers({
      enabled: true,
      baseURL: 'https://example.com',
      browsers: ['chromium'],
      headless: true,
    }), ['chromium', 'firefox', 'webkit']);
    assert.deepEqual(resolvePlaywrightBrowsers({
      enabled: true,
      baseURL: 'https://example.com',
      browser: 'chromium',
      headless: true,
    }), ['chromium', 'firefox', 'webkit']);
    assert.deepEqual(resolvePlaywrightBrowsers({
      enabled: true,
      baseURL: 'https://example.com',
      headless: true,
    }), [...ALL_PLAYWRIGHT_BROWSERS]);
  });

  it('keeps dedicated cross-browser engines identical to the compulsory default', () => {
    assert.deepEqual(resolveCrossBrowserEngines(), resolveCompulsoryPlaywrightBrowsers());
    assert.deepEqual(resolveCompulsoryPlaywrightBrowsers(), ['chromium', 'firefox', 'webkit']);
  });

  it('names a missing Chromium binary as BLOCKED / REQUIRES_CONFIGURATION, not a silent skip', () => {
    assert.match(MISSING_CHROMIUM_UNIT_REASON, /REQUIRES_CONFIGURATION|BLOCKED/);
    assert.match(MISSING_CHROMIUM_UNIT_REASON, /do not skip this silently/i);
  });

  it('missing dependency reason cannot be PASS', () => {
    for (const browser of ALL_PLAYWRIGHT_BROWSERS) {
      const reason = missingPlaywrightEngineReason(browser);
      assert.match(reason, /NOT_TESTED|BLOCKED/);
      assert.doesNotMatch(reason, /\bPASS\b/);
    }
  });

  it('excludes a browser that failed the launch probe and keeps the others runnable', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'classify-probe-'));
    const file = path.join(dir, 'browser-launch.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        browsers: [
          { browser: 'chromium', status: 'PASS', version: '1', durationMs: 1, reason: null },
          { browser: 'webkit', status: 'FAIL', version: null, durationMs: 1, reason: 'browserType.launch: Target closed' },
        ],
      })
    );
    const installed = ALL_PLAYWRIGHT_BROWSERS.filter((browser) => isPlaywrightBrowserInstalled(browser));
    const classified = classifyCompulsoryPlaywrightBrowsers(ALL_PLAYWRIGHT_BROWSERS, { [BROWSER_LAUNCH_PROBE_ENV]: file });
    const webkit = classified.skippedBrowsers.find((row) => row.browser === 'webkit');
    assert.ok(webkit, 'webkit must be skipped');
    assert.ok(!classified.executableBrowsers.includes('webkit'));
    assert.equal(
      webkit.reason,
      isPlaywrightBrowserInstalled('webkit')
        ? 'NOT_RUN — browser launch probe failed before tests (environment, not a test result): browserType.launch: Target closed'
        : missingPlaywrightEngineReason('webkit')
    );
    assert.ok(blockingEngineSkips(classified.skippedBrowsers).some((row) => row.browser === 'webkit'));
    for (const browser of installed.filter((name) => name !== 'webkit')) {
      assert.ok(classified.executableBrowsers.includes(browser), `${browser} must stay runnable`);
    }
  });

  it('builds --project args for every compulsory engine', () => {
    assert.deepEqual(playwrightProjectArgs(['chromium', 'firefox', 'webkit']), [
      '--project=chromium',
      '--project=firefox',
      '--project=webkit',
    ]);
  });
});
