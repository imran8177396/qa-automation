import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../../../fixtures/qa-test';
import { PATHS } from '../../../scripts/lib/paths';
import { startFixtureServer, type FixtureServer } from '../../../scripts/testing/serve-fixture-site';
import { runSessionLifecycleChecks } from '../../../scripts/auth/session-lifecycle-runner';
import { writeJson } from '../../../scripts/discovery/write-json';

/**
 * Fixture self-check for the session-lifecycle runner against local login.html.
 * The artifact is reports/auth/fixture-self-check/, not the product
 * reports/auth/session-lifecycle.json that coverage applies to the AUT.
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

test('@session-lifecycle records the fixture self-check outside the product auth artifact', async ({ browser }) => {
  const report = await runSessionLifecycleChecks(browser, {
    baseURL: server.url,
    credentials: FIXTURE_CREDENTIALS,
    allowSafeLogout: true,
  });
  fs.mkdirSync(path.dirname(PATHS.fixtureSessionLifecycleFile), { recursive: true });
  writeJson(PATHS.fixtureSessionLifecycleFile, report);
  writeJson(path.join(path.dirname(PATHS.fixtureSessionLifecycleFile), 'summary.json'), {
    generatedAt: report.generatedAt,
    passCount: report.passCount,
    failCount: report.failCount,
    notTestedCount: report.notTestedCount,
    safeLogoutExecuted: report.safeLogoutExecuted,
    scenarios: report.scenarios.map((row) => ({ id: row.id, status: row.status, reason: row.reason })),
  });

  for (const row of report.scenarios) {
    await test.info().attach(`session-lifecycle-${row.id}`, {
      body: JSON.stringify({ status: row.status, reason: row.reason, finalUrl: row.finalUrl }, null, 2),
      contentType: 'application/json',
    });
  }

  expect(report.failCount, 'session lifecycle failures').toBe(0);
  expect(report.scenarios.find((row) => row.id === 'LOGOUT')?.status).toBe('PASS');
  expect(report.scenarios.find((row) => row.id === 'POST_LOGOUT_PROTECTED_ACCESS')?.status).toBe('PASS');
  expect(path.basename(PATHS.fixtureSessionLifecycleFile)).toBe('session-lifecycle.json');
  expect(path.resolve(PATHS.fixtureSessionLifecycleFile)).not.toBe(path.resolve(PATHS.sessionLifecycleFile));
});
