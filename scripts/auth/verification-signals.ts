import type { BrowserContext, Page } from '@playwright/test';
import { collectAuthPageEvidence } from './page-evidence';
import { detectLoginForm, observeLoginWall } from './login-locators';
import { isLikelyLoginRoutePath, routePathFromUrl } from './page-evidence';
import {
  detectLoginFailure,
  type LoginFailurePattern,
} from './login-failure-patterns';
import type { AuthSuccessIndicatorConfig } from './verification-types';

export const SUCCESS_INDICATOR_IDS = {
  urlChanged: 'URL_CHANGED_AUTHENTICATED_ROUTE',
  loginFormGone: 'LOGIN_FORM_DISAPPEARED',
  accountProfileUi: 'DASHBOARD_ACCOUNT_PROFILE_UI',
  logoutControl: 'LOGOUT_SIGN_OUT_CONTROL',
  authenticatedNav: 'AUTHENTICATED_NAVIGATION',
  protectedAccessible: 'PROTECTED_PAGE_ACCESSIBLE',
  sessionCookies: 'VALID_SESSION_COOKIE_STATE',
  configuredSuccess: 'CONFIGURED_SUCCESS_INDICATOR',
} as const;

export const FAILURE_INDICATOR_IDS = {
  invalidCredentials: 'INVALID_CREDENTIALS',
  loginFailed: 'LOGIN_FAILED',
  authenticationFailed: 'AUTHENTICATION_FAILED',
  accountLocked: 'ACCOUNT_LOCKED',
  formValidationError: 'LOGIN_FORM_VALIDATION_ERROR',
  redirectedToLogin: 'REDIRECTED_BACK_TO_LOGIN',
  protectedToLogin: 'PROTECTED_REDIRECTS_TO_LOGIN',
} as const;

export interface CollectedVerificationSignals {
  success: string[];
  failure: string[];
}

function pushUnique(list: string[], id: string): void {
  if (!list.includes(id)) list.push(id);
}

function mapFailureCategory(category: string | undefined): string | null {
  switch (category) {
    case 'invalid_credentials':
      return FAILURE_INDICATOR_IDS.invalidCredentials;
    case 'login_failed':
      return FAILURE_INDICATOR_IDS.loginFailed;
    case 'authentication_failed':
      return FAILURE_INDICATOR_IDS.authenticationFailed;
    case 'account_locked':
      return FAILURE_INDICATOR_IDS.accountLocked;
    default:
      return category ? FAILURE_INDICATOR_IDS.authenticationFailed : null;
  }
}

export async function collectVerificationSignals(
  page: Page,
  input: {
    loginPageUrl: string;
    failurePatterns: LoginFailurePattern[];
    successIndicator?: AuthSuccessIndicatorConfig;
    protectedPageUrl?: string;
  }
): Promise<CollectedVerificationSignals> {
  const success: string[] = [];
  const failure: string[] = [];
  const finalUrl = page.url();

  const loginFailure = await detectLoginFailure(page, input.failurePatterns);
  if (loginFailure.failed) {
    const mapped = mapFailureCategory(loginFailure.category);
    if (mapped) pushUnique(failure, mapped);
  }

  const wall = await observeLoginWall(page);
  if (wall.gatedMessage) {
    pushUnique(failure, FAILURE_INDICATOR_IDS.authenticationFailed);
  }

  const loginForm = await detectLoginForm(page);
  const passwordVisible = await page
    .locator('input[type="password"]')
    .first()
    .isVisible()
    .catch(() => false);

  const validationVisible = await page
    .locator('[role="alert"], [aria-invalid="true"], .error, .invalid, [class*="error"]')
    .first()
    .isVisible()
    .catch(() => false);

  if (loginForm && passwordVisible && validationVisible) {
    pushUnique(failure, FAILURE_INDICATOR_IDS.formValidationError);
  }

  if (finalUrl !== input.loginPageUrl && isLikelyLoginRoutePath(routePathFromUrl(finalUrl)) && loginForm) {
    pushUnique(failure, FAILURE_INDICATOR_IDS.redirectedToLogin);
  }

  if (input.protectedPageUrl) {
    try {
      const protectedPath = routePathFromUrl(input.protectedPageUrl);
      const currentPath = routePathFromUrl(finalUrl);
      if (protectedPath !== currentPath && isLikelyLoginRoutePath(currentPath) && loginForm) {
        pushUnique(failure, FAILURE_INDICATOR_IDS.protectedToLogin);
      } else if (protectedPath === currentPath || finalUrl.startsWith(input.protectedPageUrl)) {
        pushUnique(success, SUCCESS_INDICATOR_IDS.protectedAccessible);
      }
    } catch {
      /* ignore invalid protected URL */
    }
  }

  if (finalUrl !== input.loginPageUrl && !isLikelyLoginRoutePath(routePathFromUrl(finalUrl))) {
    pushUnique(success, SUCCESS_INDICATOR_IDS.urlChanged);
  }

  if (!loginForm || !passwordVisible) {
    pushUnique(success, SUCCESS_INDICATOR_IDS.loginFormGone);
  }

  const uiEvidence = await collectAuthPageEvidence(page, { gatedMessage: wall.gatedMessage });
  if (uiEvidence.logoutOrSignOutControl) {
    pushUnique(success, SUCCESS_INDICATOR_IDS.logoutControl);
  }
  if (uiEvidence.accountOrProfileControl) {
    pushUnique(success, SUCCESS_INDICATOR_IDS.accountProfileUi);
  }
  if (uiEvidence.logoutOrSignOutControl || uiEvidence.accountOrProfileControl) {
    pushUnique(success, SUCCESS_INDICATOR_IDS.authenticatedNav);
  }

  const cookieNames = await sessionCookieNamesOnly(page.context());
  if (cookieNames.length > 0) {
    pushUnique(success, SUCCESS_INDICATOR_IDS.sessionCookies);
  }

  if (input.successIndicator) {
    const configured = await configuredSuccessIndicatorMet(page, input.successIndicator);
    if (configured) pushUnique(success, SUCCESS_INDICATOR_IDS.configuredSuccess);
  }

  return { success, failure };
}

async function sessionCookieNamesOnly(context: BrowserContext): Promise<string[]> {
  const state = await context.storageState();
  return state.cookies
    .map((cookie) => (typeof cookie.name === 'string' ? cookie.name : ''))
    .filter(Boolean)
    .slice(0, 50);
}

async function configuredSuccessIndicatorMet(
  page: Page,
  config: AuthSuccessIndicatorConfig
): Promise<boolean> {
  if (config.selector?.trim()) {
    const visible = await page
      .locator(config.selector.trim())
      .first()
      .isVisible()
      .catch(() => false);
    if (visible) return true;
  }
  if (config.urlPattern?.trim()) {
    try {
      if (new RegExp(config.urlPattern.trim(), 'iu').test(page.url())) return true;
    } catch {
      /* invalid config regex */
    }
  }
  if (config.textPattern?.trim()) {
    try {
      const pattern = new RegExp(config.textPattern.trim(), 'iu');
      const text = (await page.locator('body').innerText().catch(() => '')).slice(0, 4000);
      if (pattern.test(text)) return true;
    } catch {
      /* invalid config regex */
    }
  }
  return false;
}

export { sessionCookieNamesOnly };
