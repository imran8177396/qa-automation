import type { Browser, BrowserContext, Page } from '@playwright/test';
import { redactSecrets } from '../core/safety-policy';
import { executionIdFromEnv } from './verification-engine';
import { executeLogin } from './login-handler';
import { resolveAuthConfig } from './config';
import type { AuthCredentials } from './types';
import {
  SESSION_LIFECYCLE_SCENARIO_IDS,
  SESSION_LIFECYCLE_LABELS,
  type SessionLifecycleReport,
  type SessionLifecycleScenarioId,
  type SessionLifecycleScenarioResult,
  type SessionLifecycleStatus,
} from './session-lifecycle-types';

export const FIXTURE_SESSION_COOKIE = 'qa_fixture_session';

export interface SessionLifecycleRunOptions {
  baseURL: string;
  credentials: AuthCredentials | null;
  loginPath?: string;
  protectedPath?: string;
  logoutSelector?: string;
  allowSafeLogout?: boolean;
  executionId?: string;
}

function scenario(
  id: SessionLifecycleScenarioId,
  status: SessionLifecycleStatus,
  reason: string,
  urls?: { url?: string; finalUrl?: string }
): SessionLifecycleScenarioResult {
  return {
    id,
    label: SESSION_LIFECYCLE_LABELS[id],
    status,
    reason: redactSecrets(reason) as string,
    url: urls?.url,
    finalUrl: urls?.finalUrl,
    timestamp: new Date().toISOString(),
  };
}

export function canSafelyExecuteLogout(baseURL: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.QA_AUTH_SAFE_LOGOUT === '1' || env.QA_AUTH_SAFE_LOGOUT === 'true') return true;
  try {
    const host = new URL(baseURL).hostname;
    return host === '127.0.0.1' || host === 'localhost' || host === '::1';
  } catch {
    return false;
  }
}

async function loginWallVisible(page: Page): Promise<boolean> {
  const url = page.url();
  if (/login|signin|sign-in/i.test(url)) return true;
  const password = page.locator('input[type="password"]').first();
  return password.isVisible().catch(() => false);
}

async function protectedInventoryVisible(page: Page): Promise<boolean> {
  const h1 = page.locator('h1').first();
  const text = (await h1.innerText().catch(() => '')).trim();
  return /products|inventory|authed/i.test(text) || (text.length > 0 && !(await loginWallVisible(page)));
}

function summarize(scenarios: SessionLifecycleScenarioResult[]): Pick<
  SessionLifecycleReport,
  'passCount' | 'failCount' | 'notTestedCount'
> {
  return {
    passCount: scenarios.filter((row) => row.status === 'PASS').length,
    failCount: scenarios.filter((row) => row.status === 'FAIL').length,
    notTestedCount: scenarios.filter((row) => row.status === 'NOT_TESTED').length,
  };
}

export function buildBlockedSessionLifecycleReport(input: {
  baseURL: string | null;
  reason: string;
}): SessionLifecycleReport {
  const scenarios = SESSION_LIFECYCLE_SCENARIO_IDS.map((id) =>
    scenario(
      id,
      id === 'SUCCESSFUL_LOGIN' ? 'BLOCKED' : 'NOT_APPLICABLE',
      id === 'SUCCESSFUL_LOGIN' ? input.reason : `Not executed — ${input.reason}`
    )
  );
  return {
    generatedAt: new Date().toISOString(),
    seedUrl: input.baseURL,
    baseURL: input.baseURL,
    executionId: executionIdFromEnv(),
    safeLogoutExecuted: false,
    scenarios,
    ...summarize(scenarios),
  };
}

/** Authentication is not required for the target: no lifecycle scenario applies, none is PASS. */
export function buildNotApplicableSessionLifecycleReport(input: {
  baseURL: string | null;
  reason: string;
}): SessionLifecycleReport {
  const scenarios = SESSION_LIFECYCLE_SCENARIO_IDS.map((id) => scenario(id, 'NOT_APPLICABLE', input.reason));
  return {
    generatedAt: new Date().toISOString(),
    seedUrl: input.baseURL,
    baseURL: input.baseURL,
    executionId: executionIdFromEnv(),
    safeLogoutExecuted: false,
    scenarios,
    ...summarize(scenarios),
  };
}

export async function runSessionLifecycleChecks(
  browser: Browser,
  options: SessionLifecycleRunOptions
): Promise<SessionLifecycleReport> {
  const config = resolveAuthConfig();
  const loginPath = options.loginPath ?? '/login.html';
  const protectedPath = options.protectedPath ?? '/authed.html';
  const logoutSelector = options.logoutSelector ?? '#logout';
  const safeLogout =
    options.allowSafeLogout ?? canSafelyExecuteLogout(options.baseURL);
  const scenarios: SessionLifecycleScenarioResult[] = [];
  const base = options.baseURL.replace(/\/+$/, '');

  if (!options.credentials) {
    return buildBlockedSessionLifecycleReport({
      baseURL: options.baseURL,
      reason: 'Credentials were not available — session lifecycle was not executed.',
    });
  }

  let context: BrowserContext | undefined;
  let page: Page | undefined;

  const openPage = async (storageState?: Awaited<ReturnType<BrowserContext['storageState']>>) => {
    if (context) await context.close().catch(() => undefined);
    context = await browser.newContext({
      baseURL: options.baseURL,
      storageState,
    });
    page = await context.newPage();
    return page;
  };

  try {
    // 1 — Successful login
    await openPage();
    await page!.goto(loginPath, { waitUntil: 'domcontentloaded', timeout: 35000 });
    const login = await executeLogin(page!, options.credentials, {
      failurePatterns: config.loginFailurePatterns,
      successIndicator: config.successIndicator,
      executionId: options.executionId ?? executionIdFromEnv(),
    });
    if (login.status !== 'AUTHENTICATION_SUCCESSFUL') {
      scenarios.push(
        scenario(
          'SUCCESSFUL_LOGIN',
          login.status === 'AUTHENTICATION_BLOCKED' ? 'BLOCKED' : 'FAIL',
          login.reason,
          { url: login.loginPageUrl, finalUrl: login.afterUrl }
        )
      );
      for (const id of SESSION_LIFECYCLE_SCENARIO_IDS.slice(1)) {
        scenarios.push(
          scenario(id, 'NOT_APPLICABLE', 'Skipped — login did not succeed.')
        );
      }
      return finalize(options, scenarios, false);
    }
    scenarios.push(
      scenario('SUCCESSFUL_LOGIN', 'PASS', 'Login verification succeeded.', {
        url: login.loginPageUrl,
        finalUrl: login.afterUrl ?? page!.url(),
      })
    );

    const storageAfterLogin = await context!.storageState();

    // 2 — Authenticated navigation
    await page!.goto(protectedPath, { waitUntil: 'domcontentloaded' });
    const navLink = page!.getByRole('link', { name: /inventory|products|authed/i }).first();
    if (await navLink.isVisible().catch(() => false)) {
      await navLink.click();
      await page!.waitForLoadState('domcontentloaded').catch(() => undefined);
    }
    scenarios.push(
      scenario(
        'AUTHENTICATED_NAVIGATION',
        (await protectedInventoryVisible(page!)) && !(await loginWallVisible(page!))
          ? 'PASS'
          : 'FAIL',
        (await loginWallVisible(page!))
          ? 'Navigation ended on a login surface — session was not preserved.'
          : 'Authenticated navigation remained inside the protected area.',
        { url: protectedPath, finalUrl: page!.url() }
      )
    );

    // 3 — Session persistence (new context, same storage)
    await openPage(storageAfterLogin);
    await page!.goto(protectedPath, { waitUntil: 'domcontentloaded' });
    scenarios.push(
      scenario(
        'SESSION_PERSISTENCE',
        (await protectedInventoryVisible(page!)) && !(await loginWallVisible(page!))
          ? 'PASS'
          : 'FAIL',
        (await loginWallVisible(page!))
          ? 'Stored session did not grant access to the protected page.'
          : 'Stored session granted access without repeating login.',
        { url: protectedPath, finalUrl: page!.url() }
      )
    );

    // 4 — Protected page access
    scenarios.push(
      scenario(
        'PROTECTED_PAGE_ACCESS',
        (await protectedInventoryVisible(page!)) && !(await loginWallVisible(page!))
          ? 'PASS'
          : 'FAIL',
        (await loginWallVisible(page!))
          ? 'Protected page was not accessible with a valid session.'
          : 'Protected page content was accessible with a valid session.',
        { url: protectedPath, finalUrl: page!.url() }
      )
    );

    // 5 — Logout (safe only)
    if (!safeLogout) {
      scenarios.push(
        scenario(
          'LOGOUT',
          'NOT_TESTED',
          'Logout was not executed — safe logout is not enabled for this target (set QA_AUTH_SAFE_LOGOUT=1 only with an explicit safety allowlist).'
        )
      );
      scenarios.push(
        scenario(
          'POST_LOGOUT_PROTECTED_ACCESS',
          'NOT_TESTED',
          'Post-logout access was not evaluated because logout was not executed safely.'
        )
      );
    } else {
      await page!.goto(protectedPath, { waitUntil: 'domcontentloaded' });
      const logout = page!.locator(logoutSelector).first();
      if (!(await logout.isVisible().catch(() => false))) {
        scenarios.push(
          scenario('LOGOUT', 'NOT_TESTED', 'Logout control was not visible on the protected page.')
        );
        scenarios.push(
          scenario(
            'POST_LOGOUT_PROTECTED_ACCESS',
            'NOT_TESTED',
            'Post-logout access was not evaluated — logout control was unavailable.'
          )
        );
      } else {
        await logout.click();
        await page!.waitForLoadState('domcontentloaded').catch(() => undefined);
        scenarios.push(
          scenario('LOGOUT', 'PASS', 'Logout control was activated on the test session.', {
            url: protectedPath,
            finalUrl: page!.url(),
          })
        );

        await page!.goto(protectedPath, { waitUntil: 'domcontentloaded' });
        const stillAuthed = (await protectedInventoryVisible(page!)) && !(await loginWallVisible(page!));
        scenarios.push(
          scenario(
            'POST_LOGOUT_PROTECTED_ACCESS',
            stillAuthed ? 'FAIL' : 'PASS',
            stillAuthed
              ? 'Protected page remained accessible after logout — session was not invalidated.'
              : 'Protected page was not accessible after logout.',
            { url: protectedPath, finalUrl: page!.url() }
          )
        );
      }
    }

    // 7 — Session expiration (simulate by clearing cookies — test session only)
    await openPage(storageAfterLogin);
    await page!.goto(protectedPath, { waitUntil: 'domcontentloaded' });
    await context!.clearCookies();
    await page!.goto(protectedPath, { waitUntil: 'domcontentloaded' });
    const expiredBlocked = !(await protectedInventoryVisible(page!)) || (await loginWallVisible(page!));
    scenarios.push(
      scenario(
        'SESSION_EXPIRATION',
        safeLogout ? (expiredBlocked ? 'PASS' : 'FAIL') : 'NOT_TESTED',
        safeLogout
          ? expiredBlocked
            ? 'Simulated session expiry (cleared cookies) blocked protected access.'
            : 'Protected content remained available after cookies were cleared — expiration handling unclear.'
          : 'Session expiration was not simulated on this target without safe test-session controls.',
        { url: protectedPath, finalUrl: page!.url() }
      )
    );

    // 8 — Invalid session
    await openPage({
      cookies: [
        {
          name: FIXTURE_SESSION_COOKIE,
          value: 'invalid-test-session',
          domain: new URL(options.baseURL).hostname,
          path: '/',
        },
      ],
    } as Awaited<ReturnType<BrowserContext['storageState']>>);
    await page!.goto(protectedPath, { waitUntil: 'domcontentloaded' });
    const invalidBlocked = (await loginWallVisible(page!)) || !(await protectedInventoryVisible(page!));
    scenarios.push(
      scenario(
        'INVALID_SESSION',
        invalidBlocked ? 'PASS' : 'FAIL',
        invalidBlocked
          ? 'Invalid session material did not grant protected access.'
          : 'Protected page accepted an invalid session cookie.',
        { url: protectedPath, finalUrl: page!.url() }
      )
    );

    // 9 — Re-authentication
    await openPage();
    await page!.goto(loginPath, { waitUntil: 'domcontentloaded' });
    const reLogin = await executeLogin(page!, options.credentials, {
      failurePatterns: config.loginFailurePatterns,
      successIndicator: config.successIndicator,
    });
    scenarios.push(
      scenario(
        'RE_AUTHENTICATION',
        reLogin.status === 'AUTHENTICATION_SUCCESSFUL' ? 'PASS' : 'FAIL',
        reLogin.reason,
        { url: loginPath, finalUrl: reLogin.afterUrl ?? page!.url() }
      )
    );

    return finalize(options, scenarios, safeLogout);
  } finally {
    if (context) await context.close().catch(() => undefined);
  }
}

function finalize(
  options: SessionLifecycleRunOptions,
  scenarios: SessionLifecycleScenarioResult[],
  safeLogoutExecuted: boolean
): SessionLifecycleReport {
  return {
    generatedAt: new Date().toISOString(),
    seedUrl: options.baseURL,
    baseURL: options.baseURL,
    executionId: options.executionId ?? executionIdFromEnv(),
    safeLogoutExecuted,
    scenarios,
    ...summarize(scenarios),
  };
}
