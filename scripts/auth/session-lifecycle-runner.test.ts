import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chromium, type Browser } from '@playwright/test';
import { startFixtureServer } from '../testing/serve-fixture-site';
import { isPlaywrightBrowserInstalled, MISSING_CHROMIUM_UNIT_REASON } from '../lib/playwright-browsers';
import { buildNotApplicableSessionLifecycleReport, runSessionLifecycleChecks } from './session-lifecycle-runner';
import { SESSION_LIFECYCLE_SCENARIO_IDS } from './session-lifecycle-types';

describe('session lifecycle runner', () => {
  it('marks every scenario NOT_APPLICABLE (never PASS) when authentication is not required', () => {
    const report = buildNotApplicableSessionLifecycleReport({
      baseURL: 'https://public.example/',
      reason: 'Authentication NOT_REQUIRED for this target (case NO_AUTHENTICATION) — session lifecycle is not applicable.',
    });
    assert.equal(report.scenarios.length, SESSION_LIFECYCLE_SCENARIO_IDS.length);
    assert.ok(report.scenarios.every((row) => row.status === 'NOT_APPLICABLE'));
    assert.equal(report.passCount, 0);
    assert.equal(report.failCount, 0);
    assert.equal(report.safeLogoutExecuted, false);
  });

  it(
    'executes fixture logout and blocks post-logout protected access',
    { timeout: 120000 },
    async () => {
      assert.ok(isPlaywrightBrowserInstalled('chromium'), MISSING_CHROMIUM_UNIT_REASON);
      const server = await startFixtureServer();
      let browser: Browser | undefined;
      try {
        browser = await chromium.launch({ timeout: 30000 });
        const report = await runSessionLifecycleChecks(browser, {
          baseURL: server.url,
          credentials: { username: 'fixture-user', password: 'fixture-pass' },
          allowSafeLogout: true,
        });
        assert.equal(report.failCount, 0);
        const logout = report.scenarios.find((row) => row.id === 'LOGOUT');
        const post = report.scenarios.find((row) => row.id === 'POST_LOGOUT_PROTECTED_ACCESS');
        assert.equal(logout?.status, 'PASS');
        assert.equal(post?.status, 'PASS');
        assert.ok(report.safeLogoutExecuted);
      } finally {
        await browser?.close();
        await server.close();
      }
    }
  );
});
