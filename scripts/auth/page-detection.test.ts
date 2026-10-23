import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chromium, type Browser } from '@playwright/test';
import { startFixtureServer } from '../testing/serve-fixture-site';
import { isPlaywrightBrowserInstalled, MISSING_CHROMIUM_UNIT_REASON } from '../lib/playwright-browsers';
import { collectAuthPageEvidence } from './page-evidence';
import { discoverPageAuthentication } from './discover-page-auth';
import { FIXTURE_SESSION_COOKIE } from './session-lifecycle-runner';

describe('collectAuthPageEvidence()', () => {
  it(
    'observes login controls on fixture login.html',
    { timeout: 60000 },
    async () => {
      assert.ok(isPlaywrightBrowserInstalled('chromium'), MISSING_CHROMIUM_UNIT_REASON);
      const server = await startFixtureServer();
      let browser: Browser | undefined;
      try {
        browser = await chromium.launch({ timeout: 30000 });
        const page = await browser.newPage();
        await page.goto(`${server.url}/login.html`, { waitUntil: 'load' });
        const evidence = await collectAuthPageEvidence(page);
        assert.equal(evidence.passwordInput, true);
        assert.equal(evidence.usernameInput, true);
        assert.equal(evidence.loginOrSignInButton, true);
        assert.equal(evidence.loginFormObserved, true);
        assert.equal(evidence.likelyLoginRoute, true);
        await page.close();
      } finally {
        await browser?.close();
        await server.close();
      }
    }
  );

  it(
    'observes logout on authed fixture without inventing login fields',
    { timeout: 60000 },
    async () => {
      assert.ok(isPlaywrightBrowserInstalled('chromium'), MISSING_CHROMIUM_UNIT_REASON);
      const server = await startFixtureServer();
      let browser: Browser | undefined;
      try {
        browser = await chromium.launch({ timeout: 30000 });
        const page = await browser.newPage();
        await page.context().addCookies([{ name: FIXTURE_SESSION_COOKIE, value: '1', url: server.url }]);
        await page.goto(`${server.url}/authed.html`, { waitUntil: 'load' });
        const evidence = await collectAuthPageEvidence(page);
        assert.equal(evidence.logoutOrSignOutControl, true);
        assert.equal(evidence.passwordInput, false);
        await page.close();
      } finally {
        await browser?.close();
        await server.close();
      }
    }
  );
});

describe('discoverPageAuthentication()', () => {
  it(
    'returns normalized LOGIN_PAGE row for fixture login',
    { timeout: 60000 },
    async () => {
      assert.ok(isPlaywrightBrowserInstalled('chromium'), MISSING_CHROMIUM_UNIT_REASON);
      const server = await startFixtureServer();
      let browser: Browser | undefined;
      try {
        browser = await chromium.launch({ timeout: 30000 });
        const page = await browser.newPage();
        await page.goto(`${server.url}/login.html`, { waitUntil: 'load' });
        const row = await discoverPageAuthentication({
          page,
          pageUrl: page.url(),
          access: 'public',
          authenticatedSession: false,
        });
        assert.equal(row.pageType, 'LOGIN_PAGE');
        assert.equal(row.authentication, 'PUBLIC');
        assert.match(row.route, /login\.html/);
        await page.close();
      } finally {
        await browser?.close();
        await server.close();
      }
    }
  );
});
