import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseOrchestratorCli } from './resolve-url';
import { timeoutMsForStageKey, STAGE_TIMEOUT_MS } from './stage-timeouts';
import {
  FAST_PLAYWRIGHT_LIMITS,
  FAST_QUICK_CHECK_BROWSER_REASON,
  FAST_RETEST_REASON,
  accessibilityGlobalTimeoutMs,
  activePlaywrightLimits,
  renderQuickCheckNotice,
  renderRunQaLastRunText,
  resolveFastRunPlan,
} from './fast-mode';
import {
  classifyCompulsoryPlaywrightBrowsers,
  launchedEnginesPassed,
} from '../lib/playwright-browsers';

describe('--fast quick check plan', () => {
  it('launches Chromium only and records Firefox and WebKit as NOT_TESTED', () => {
    const plan = resolveFastRunPlan(true);
    assert.equal(plan.fast, true);
    assert.deepEqual(plan.browsersToLaunch, ['chromium']);
    assert.equal(plan.browsersNotTested.length, 2);
    for (const row of plan.browsersNotTested) {
      assert.equal(row.status, 'NOT_TESTED');
      assert.equal(row.reason, FAST_QUICK_CHECK_BROWSER_REASON);
    }
    assert.deepEqual(
      plan.browsersNotTested.map((row) => row.browser),
      ['firefox', 'webkit']
    );
  });

  it('skips retest with an explicit NOT_TESTED reason', () => {
    const plan = resolveFastRunPlan(true);
    assert.equal(plan.retest.execute, false);
    assert.equal(plan.retest.status, 'NOT_TESTED');
    assert.match(plan.retest.reason ?? '', /NOT_TESTED/);
    assert.match(plan.retest.reason ?? '', new RegExp(FAST_RETEST_REASON.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  });

  it('full mode does not set chromium-only or the retest skip', () => {
    const plan = resolveFastRunPlan(false);
    assert.equal(plan.fast, false);
    assert.deepEqual(plan.browsersToLaunch, ['chromium', 'firefox', 'webkit']);
    assert.deepEqual(plan.browsersNotTested, []);
    assert.equal(plan.retest.execute, true);
    assert.equal(plan.retest.status, 'RUN');
    assert.equal(plan.retest.reason, null);
  });

  it('parseOrchestratorCli treats --fast as explicit and not part of Playwright args', () => {
    const parsed = parseOrchestratorCli(['https://www.example.com/', '--fast', '--max-pages=3']);
    assert.equal(parsed.fast, true);
    assert.equal(parsed.url, 'https://www.example.com/');
    assert.deepEqual(parsed.extraArgs, ['--max-pages=3']);

    const full = parseOrchestratorCli(['https://www.example.com/']);
    assert.equal(full.fast, false);
  });

  it('shortens stage ceilings only when the fast env is passed in', () => {
    assert.equal(timeoutMsForStageKey('accessibility', {}), STAGE_TIMEOUT_MS.accessibility);
    assert.equal(timeoutMsForStageKey('accessibility', { QA_FAST: '1' }) < STAGE_TIMEOUT_MS.accessibility, true);
    assert.equal(timeoutMsForStageKey('e2e', {}), STAGE_TIMEOUT_MS.e2e);
  });

  it('classifies Firefox and WebKit as the quick-check reason only in fast mode', () => {
    const full = classifyCompulsoryPlaywrightBrowsers(['chromium', 'firefox', 'webkit'], {});
    assert.equal(
      full.skippedBrowsers.some((row) => row.reason === FAST_QUICK_CHECK_BROWSER_REASON),
      false
    );

    const fast = classifyCompulsoryPlaywrightBrowsers(['chromium', 'firefox', 'webkit'], { QA_FAST: '1' });
    assert.deepEqual(
      fast.executableBrowsers.filter((browser) => browser !== 'chromium'),
      []
    );
    assert.equal(
      fast.skippedBrowsers.find((row) => row.browser === 'firefox')?.reason,
      FAST_QUICK_CHECK_BROWSER_REASON
    );
    assert.equal(
      fast.skippedBrowsers.find((row) => row.browser === 'webkit')?.reason,
      FAST_QUICK_CHECK_BROWSER_REASON
    );
    const blocking = fast.skippedBrowsers.filter((row) => row.reason !== FAST_QUICK_CHECK_BROWSER_REASON);
    assert.equal(launchedEnginesPassed(0, fast.skippedBrowsers), blocking.length === 0);
    assert.equal(launchedEnginesPassed(1, fast.skippedBrowsers), false);
  });

  it('labels the end summary and last-run text as a quick check', () => {
    const notice = renderQuickCheckNotice();
    assert.match(notice, /QUICK CHECK — not a full run/);
    assert.match(notice, /NOT_TESTED/);
    assert.match(notice, /Firefox/);
    assert.match(notice, /WebKit/);
    assert.match(notice, /Retest/);
    const lastRun = renderRunQaLastRunText({
      url: 'https://www.example.com/',
      fast: true,
      overall: 'BLOCKED',
      wrapperExit: 0,
    });
    assert.match(lastRun, /QUICK CHECK — not a full run/);
    assert.match(lastRun, /not a complete run/i);
    const fullRun = renderRunQaLastRunText({
      url: 'https://www.example.com/',
      fast: false,
      overall: 'PASS',
      wrapperExit: 0,
    });
    assert.match(fullRun, /FULL RUN/);
    assert.doesNotMatch(fullRun, /QUICK CHECK/);
  });

  it('uses shorter Playwright waits only in fast mode', () => {
    const full = { testTimeoutMs: 120_000, expectTimeoutMs: 20_000, actionTimeoutMs: 20_000, navigationTimeoutMs: 45_000 };
    assert.deepEqual(activePlaywrightLimits(full, {}), full);
    assert.deepEqual(activePlaywrightLimits(full, { QA_FAST: '1' }), FAST_PLAYWRIGHT_LIMITS);
    assert.equal(accessibilityGlobalTimeoutMs({}), 50 * 60_000);
    assert.equal(accessibilityGlobalTimeoutMs({ QA_FAST: '1' }), 18 * 60_000);
  });
});
