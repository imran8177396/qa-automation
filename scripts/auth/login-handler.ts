import type { Page } from '@playwright/test';
import { redactSecrets } from '../core/safety-policy';
import type { AuthCredentials } from './types';
import type { LoginFailurePattern } from './login-failure-patterns';
import { DEFAULT_LOGIN_FAILURE_PATTERNS } from './login-failure-patterns';
import type { AuthSuccessIndicatorConfig } from './verification-types';
import { executionIdFromEnv } from './verification-engine';
import { resolveVisibleLoginForm } from './login-locators';
import { verifyAuthenticationAfterLogin } from './login-verifier';
import type { LoginExecutionResult } from './login-result';
import {
  announceManualAuthenticationRequired,
  blockedResultForManualGate,
  detectManualAuthenticationGateFromText,
  detectManualAuthenticationGateOnPage,
  manualAuthenticationCompletionEnabled,
  waitForManualAuthenticationCompletion,
} from './manual-authentication-gate';

const DEFAULT_NAVIGATION_TIMEOUT_MS = 15000;

function safeErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return redactSecrets(message) as string;
}

async function waitForLoginStateChange(page: Page, loginPageUrl: string, timeoutMs: number): Promise<void> {
  await page
    .waitForFunction(
      ({ startUrl }) => {
        if (window.location.href !== startUrl) return true;
        const password = document.querySelector('input[type="password"]');
        if (!password) return true;
        const style = window.getComputedStyle(password);
        const rect = password.getBoundingClientRect();
        const visible =
          style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
        return !visible;
      },
      { startUrl: loginPageUrl },
      { timeout: timeoutMs }
    )
    .catch(() => undefined);
  await page.waitForLoadState('load', { timeout: 8000 }).catch(() => undefined);
}

export interface ExecuteLoginOptions {
  failurePatterns?: LoginFailurePattern[];
  navigationTimeoutMs?: number;
  successIndicator?: AuthSuccessIndicatorConfig;
  protectedPageUrl?: string;
  executionId?: string;
}

/**
 * Observed-form login execution — discovery-driven locators, single submit control,
 * no invented selectors, no credential logging.
 */
export async function executeLogin(
  page: Page,
  credentials: AuthCredentials,
  options: ExecuteLoginOptions = {}
): Promise<LoginExecutionResult> {
  const failurePatterns =
    options.failurePatterns && options.failurePatterns.length > 0
      ? options.failurePatterns
      : DEFAULT_LOGIN_FAILURE_PATTERNS;
  const navigationTimeoutMs = options.navigationTimeoutMs ?? DEFAULT_NAVIGATION_TIMEOUT_MS;
  const loginPageUrl = page.url();

  const preGate = await detectManualAuthenticationGateOnPage(page);
  if (preGate) {
    if (manualAuthenticationCompletionEnabled()) {
      announceManualAuthenticationRequired(preGate);
      const manualWait = await waitForManualAuthenticationCompletion(page, {
        loginPageUrl,
        failurePatterns,
        successIndicator: options.successIndicator,
        protectedPageUrl: options.protectedPageUrl,
        executionId: options.executionId ?? executionIdFromEnv(),
      });
      if (manualWait.authenticated) {
        return {
          status: 'AUTHENTICATION_SUCCESSFUL',
          attempted: false,
          reason: manualWait.reason,
          loginPageUrl,
          afterUrl: manualWait.afterUrl,
          verification: manualWait.record,
        };
      }
      const blocked = blockedResultForManualGate(preGate, loginPageUrl, false);
      return {
        status: 'AUTHENTICATION_BLOCKED',
        attempted: false,
        reason: blocked.reason,
        loginPageUrl,
        afterUrl: manualWait.afterUrl,
        verification: manualWait.record,
        manualAuthenticationRequired: true,
        manualGateKind: blocked.manualGateKind,
      };
    }
    const blocked = blockedResultForManualGate(preGate, loginPageUrl, false);
    return {
      status: 'AUTHENTICATION_BLOCKED',
      attempted: false,
      reason: blocked.reason,
      loginPageUrl,
      manualAuthenticationRequired: true,
      manualGateKind: blocked.manualGateKind,
    };
  }

  const form = await resolveVisibleLoginForm(page);
  if (!form) {
    return {
      status: 'AUTHENTICATION_BLOCKED',
      attempted: false,
      reason: 'No visible username/email, password, and submit/login control were observed — login was not invented',
      loginPageUrl,
    };
  }

  const evidence = {
    usernameFieldLocator: form.usernameLocator,
    passwordFieldLocator: form.passwordLocator,
    submitControlLocator: form.submitLocator,
  };

  try {
    await page.locator(form.usernameLocator).fill(credentials.username);
    await page.locator(form.passwordLocator).fill(credentials.password);
    await page.locator(form.submitLocator).click();
    await waitForLoginStateChange(page, loginPageUrl, navigationTimeoutMs);
    await page
      .locator('h1, main, [role="main"], a[href]')
      .first()
      .waitFor({ state: 'attached', timeout: 8000 })
      .catch(() => undefined);
  } catch (error) {
    return {
      status: 'UNKNOWN',
      attempted: true,
      reason: `Login attempt failed: ${safeErrorMessage(error)}`,
      loginPageUrl,
      evidence,
    };
  }

  const verification = await verifyAuthenticationAfterLogin(page, {
    loginPageUrl,
    failurePatterns,
    successIndicator: options.successIndicator,
    protectedPageUrl: options.protectedPageUrl,
    executionId: options.executionId ?? executionIdFromEnv(),
  });

  if (!verification.authenticated) {
    const postGate =
      detectManualAuthenticationGateFromText(
        [verification.reason, ...(verification.record.failureIndicators ?? [])].join('\n')
      ) ?? (await detectManualAuthenticationGateOnPage(page));

    if (postGate) {
      if (manualAuthenticationCompletionEnabled()) {
        announceManualAuthenticationRequired(postGate);
        const manualWait = await waitForManualAuthenticationCompletion(page, {
          loginPageUrl,
          failurePatterns,
          successIndicator: options.successIndicator,
          protectedPageUrl: options.protectedPageUrl,
          executionId: options.executionId ?? executionIdFromEnv(),
        });
        if (manualWait.authenticated) {
          return {
            status: 'AUTHENTICATION_SUCCESSFUL',
            attempted: true,
            reason: manualWait.reason,
            loginPageUrl,
            afterUrl: manualWait.afterUrl,
            evidence,
            verification: manualWait.record,
          };
        }
        const blocked = blockedResultForManualGate(postGate, loginPageUrl, true);
        return {
          status: 'AUTHENTICATION_BLOCKED',
          attempted: true,
          reason: blocked.reason,
          loginPageUrl,
          afterUrl: manualWait.afterUrl,
          evidence,
          verification: manualWait.record,
          manualAuthenticationRequired: true,
          manualGateKind: blocked.manualGateKind,
        };
      }
      const blocked = blockedResultForManualGate(postGate, loginPageUrl, true);
      return {
        status: 'AUTHENTICATION_BLOCKED',
        attempted: true,
        reason: blocked.reason,
        loginPageUrl,
        afterUrl: verification.afterUrl,
        evidence,
        verification: verification.record,
        manualAuthenticationRequired: true,
        manualGateKind: blocked.manualGateKind,
      };
    }

    const status =
      verification.verificationStatus === 'FAILED'
        ? 'AUTHENTICATION_FAILED'
        : verification.verificationStatus === 'BLOCKED'
          ? 'AUTHENTICATION_BLOCKED'
          : 'UNKNOWN';
    return {
      status,
      attempted: true,
      reason: verification.reason,
      loginPageUrl,
      afterUrl: verification.afterUrl,
      evidence,
      verification: verification.record,
    };
  }

  return {
    status: 'AUTHENTICATION_SUCCESSFUL',
    attempted: true,
    reason: verification.reason,
    loginPageUrl,
    afterUrl: verification.afterUrl,
    evidence,
    verification: verification.record,
  };
}
