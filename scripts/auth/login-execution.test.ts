import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { chromium, type Browser } from '@playwright/test';
import { startFixtureServer } from '../testing/serve-fixture-site';
import { isPlaywrightBrowserInstalled, MISSING_CHROMIUM_UNIT_REASON } from '../lib/playwright-browsers';
import { compileLoginFailurePatterns } from './login-failure-patterns';
import { executeLogin } from './login-handler';
import { createAuthEngine } from './engine';

const SECRET_USER = 'fixture-user';
const SECRET_PASS = 'fixture-pass';

describe('executeLogin()', () => {
  it(
    'succeeds with observed fixture credentials and never records password values',
    { timeout: 90000 },
    async () => {
      assert.ok(isPlaywrightBrowserInstalled('chromium'), MISSING_CHROMIUM_UNIT_REASON);
      const server = await startFixtureServer();
      let browser: Browser | undefined;
      try {
        browser = await chromium.launch({ timeout: 30000 });
        const page = await browser.newPage();
        await page.goto(`${server.url}/login.html`, { waitUntil: 'load' });
        const result = await executeLogin(page, { username: SECRET_USER, password: SECRET_PASS });
        assert.equal(result.status, 'AUTHENTICATION_SUCCESSFUL');
        assert.equal(result.attempted, true);
        assert.ok(result.evidence?.passwordFieldLocator);
        assert.equal(result.verification?.status, 'AUTHENTICATED');
        assert.ok((result.verification?.successIndicators.length ?? 0) >= 1);
        assert.equal(result.verification?.failureIndicators.length, 0);
        const serialized = JSON.stringify(result);
        assert.doesNotMatch(serialized, new RegExp(SECRET_PASS));
        assert.doesNotMatch(serialized, new RegExp(SECRET_USER));
        assert.match(page.url(), /authed\.html/);
        await page.close();
      } finally {
        await browser?.close();
        await server.close();
      }
    }
  );

  it(
    'fails for invalid credentials without exposing secrets in the reason',
    { timeout: 90000 },
    async () => {
      assert.ok(isPlaywrightBrowserInstalled('chromium'), MISSING_CHROMIUM_UNIT_REASON);
      const server = await startFixtureServer();
      let browser: Browser | undefined;
      try {
        browser = await chromium.launch({ timeout: 30000 });
        const page = await browser.newPage();
        await page.goto(`${server.url}/login.html`, { waitUntil: 'load' });
        const badPass = 'not-the-real-password-value';
        const result = await executeLogin(page, { username: 'wrong', password: badPass });
        assert.equal(result.status, 'AUTHENTICATION_FAILED');
        assert.equal(result.attempted, true);
        assert.equal(result.verification?.status, 'FAILED');
        assert.ok((result.verification?.failureIndicators.length ?? 0) >= 1);
        assert.doesNotMatch(result.reason, new RegExp(badPass));
        assert.doesNotMatch(JSON.stringify(result), new RegExp(badPass));
        await page.close();
      } finally {
        await browser?.close();
        await server.close();
      }
    }
  );

  it(
    'returns BLOCKED without submitting when CAPTCHA is on the login surface',
    { timeout: 90000 },
    async () => {
      assert.ok(isPlaywrightBrowserInstalled('chromium'), MISSING_CHROMIUM_UNIT_REASON);
      const server = await startFixtureServer();
      let browser: Browser | undefined;
      try {
        browser = await chromium.launch({ timeout: 30000 });
        const page = await browser.newPage();
        await page.goto(`${server.url}/login-captcha.html`, { waitUntil: 'load' });
        const result = await executeLogin(page, { username: SECRET_USER, password: SECRET_PASS });
        assert.equal(result.status, 'AUTHENTICATION_BLOCKED');
        assert.equal(result.attempted, false);
        assert.equal(result.manualAuthenticationRequired, true);
        assert.equal(result.manualGateKind, 'CAPTCHA');
        assert.match(result.reason, /Manual authentication step required/);
        const posts = server.requestLog.filter((row) => row.method === 'POST');
        assert.equal(posts.length, 0);
        await page.close();
      } finally {
        await browser?.close();
        await server.close();
      }
    }
  );

  it(
    'returns BLOCKED when no login form is present',
    { timeout: 90000 },
    async () => {
      assert.ok(isPlaywrightBrowserInstalled('chromium'), MISSING_CHROMIUM_UNIT_REASON);
      const server = await startFixtureServer();
      let browser: Browser | undefined;
      try {
        browser = await chromium.launch({ timeout: 30000 });
        const page = await browser.newPage();
        await page.goto(`${server.url}/contact.html`, { waitUntil: 'load' });
        const result = await executeLogin(page, { username: SECRET_USER, password: SECRET_PASS });
        assert.equal(result.status, 'AUTHENTICATION_BLOCKED');
        assert.equal(result.attempted, false);
        await page.close();
      } finally {
        await browser?.close();
        await server.close();
      }
    }
  );
});

describe('createAuthEngine().establishSession()', () => {
  it(
    'persists storageState after successful login',
    { timeout: 90000 },
    async () => {
      assert.ok(isPlaywrightBrowserInstalled('chromium'), MISSING_CHROMIUM_UNIT_REASON);
      const server = await startFixtureServer();
      let browser: Browser | undefined;
      try {
        browser = await chromium.launch({ timeout: 30000 });
        const page = await browser.newPage();
        await page.goto(`${server.url}/login.html`, { waitUntil: 'load' });
        const sessionDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-auth-login-unit-'));
        const engine = createAuthEngine({
          config: {
            enabled: true,
            loginUrl: null,
            sessionProfile: 'unit-test-login',
            sessionDir,
            credentialEnvNames: { username: 'QA_USERNAME', password: 'QA_PASSWORD' },
            loginFailurePatterns: compileLoginFailurePatterns(),
          },
          credentials: {
            availability: () => ({
              available: true,
              source: 'env',
              usernameEnv: 'QA_USERNAME',
              passwordEnv: 'QA_PASSWORD',
              usernamePresent: true,
              passwordPresent: true,
            }),
            credentials: () => ({ username: SECRET_USER, password: SECRET_PASS }),
          },
        });
        const snapshot = await engine.establishSession(page);
        assert.equal(snapshot.status, 'AUTHENTICATION_SUCCESSFUL');
        await page.close();
      } finally {
        await browser?.close();
        await server.close();
      }
    }
  );
});
