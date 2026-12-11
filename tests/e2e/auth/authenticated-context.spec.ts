import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '../../../fixtures/qa-test';
import { startFixtureServer, type FixtureServer } from '../../../scripts/testing/serve-fixture-site';
import { createAuthContextLifecycle } from '../../../scripts/auth/context-lifecycle';
import { REAL_DEVICE_EMULATION_DISCLAIMER } from '../../../scripts/core/safety-policy';

/**
 * Authenticated BrowserContext integration — local fixture only.
 * Desktop browser engines (Chromium/Firefox/WebKit), not real-device authentication.
 */

const FIXTURE_CREDENTIALS = { username: 'fixture-user', password: 'fixture-pass' };

let server: FixtureServer;

test.describe.configure({ mode: 'serial' });
test.use({ screenshot: 'off', trace: 'off', video: 'off' });

test.beforeAll(async () => {
  server = await startFixtureServer();
});

test.afterAll(async () => {
  await server.close();
});

function isolatedSessionDir(label: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `qa-auth-ctx-${label}-`));
}

test('@authenticated opens inventory with a bound session context', async ({ browser }) => {
  const lifecycle = createAuthContextLifecycle({
    baseURL: server.url,
    loginPath: '/login.html',
    credentials: FIXTURE_CREDENTIALS,
    sessionDir: isolatedSessionDir('open'),
  });
  const opened = await lifecycle.openAuthenticatedContext(browser);
  expect(opened.context, opened.reason).toBeTruthy();
  expect(opened.disclaimer).toBe(REAL_DEVICE_EMULATION_DISCLAIMER);

  const page = await opened.context!.newPage();
  await page.goto('/authed.html', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('link', { name: /logout/i })).toBeVisible();
  await lifecycle.close(opened.context!);
});

test('@authenticated reuses stored session on second open (USE phase)', async ({ browser }) => {
  const sessionDir = isolatedSessionDir('reuse');
  const lifecycle = createAuthContextLifecycle({
    baseURL: server.url,
    loginPath: '/login.html',
    credentials: FIXTURE_CREDENTIALS,
    sessionDir,
  });
  const first = await lifecycle.openAuthenticatedContext(browser);
  expect(first.context).toBeTruthy();
  await lifecycle.close(first.context!);

  const second = await lifecycle.openAuthenticatedContext(browser);
  expect(second.phase).toBe('USE');
  expect(second.context).toBeTruthy();
  await lifecycle.close(second.context!);
});
