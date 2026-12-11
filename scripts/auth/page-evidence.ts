import type { Page } from '@playwright/test';
import { detectLoginForm } from './login-locators';
import type { AuthPageEvidenceSummary } from './discovery-types';

/**
 * Common login path segments — informational only. A matching route does NOT imply
 * authentication is required or that the page is a login page.
 */
const LIKELY_LOGIN_ROUTE =
  /(?:^|\/)(?:login|sign-in|signin|auth\/login|account\/login)(?:\.[a-z0-9]+)?(?:\/|$|\?|#)/i;

export function routePathFromUrl(pageUrl: string): string {
  try {
    const parsed = new URL(pageUrl);
    return `${parsed.pathname}${parsed.search}` || '/';
  } catch {
    return pageUrl;
  }
}

export function isLikelyLoginRoutePath(routeOrPathname: string): boolean {
  const path = routeOrPathname.startsWith('http')
    ? routePathFromUrl(routeOrPathname)
    : routeOrPathname;
  return LIKELY_LOGIN_ROUTE.test(path);
}

async function isVisible(page: Page, selector: string): Promise<boolean> {
  return page
    .locator(selector)
    .first()
    .isVisible()
    .catch(() => false);
}

async function roleVisible(page: Page, role: 'button' | 'link' | 'checkbox', name: RegExp): Promise<boolean> {
  return page
    .getByRole(role, { name })
    .first()
    .isVisible()
    .catch(() => false);
}

/**
 * Read-only DOM inspection. Never clicks, fills, or submits.
 * Uses Playwright semantic locators where practical (project locator standards).
 */
export async function collectAuthPageEvidence(
  page: Page,
  options: { gatedMessage?: string | null } = {}
): Promise<AuthPageEvidenceSummary> {
  const pageUrl = page.url();
  const route = routePathFromUrl(pageUrl);

  const [
    passwordInput,
    emailInputType,
    emailLabelVisible,
    usernameLabel,
    usernameName,
    loginOrSignInButton,
    submitButton,
    rememberMe,
    forgotPasswordLink,
    accountOrProfileControl,
    logoutLink,
    logoutButton,
    loginForm,
  ] = await Promise.all([
    isVisible(page, 'input[type="password"]'),
    isVisible(page, 'input[type="email"]'),
    page
      .getByLabel(/email/i)
      .first()
      .isVisible()
      .catch(() => false),
    page
      .getByLabel(/user(name)?|login|account/i)
      .first()
      .isVisible()
      .catch(() => false),
    page
      .locator('input[name*="user" i], input[id*="user" i], input[autocomplete="username"]')
      .first()
      .isVisible()
      .catch(() => false),
    roleVisible(page, 'button', /log\s*in|sign\s*in/i),
    isVisible(page, 'button[type="submit"], input[type="submit"]'),
    roleVisible(page, 'checkbox', /remember/i),
    roleVisible(page, 'link', /forgot|reset password/i),
    roleVisible(page, 'link', /account|profile|my account/i),
    roleVisible(page, 'link', /log\s*out|sign\s*out/i),
    roleVisible(page, 'button', /log\s*out|sign\s*out/i),
    detectLoginForm(page),
  ]);

  return {
    passwordInput,
    usernameInput: usernameLabel || usernameName,
    emailInput: emailInputType || emailLabelVisible,
    loginOrSignInButton: loginOrSignInButton,
    submitButton,
    rememberMe,
    forgotPasswordLink,
    accountOrProfileControl,
    logoutOrSignOutControl: logoutLink || logoutButton,
    loginFormObserved: loginForm !== null,
    likelyLoginRoute: isLikelyLoginRoutePath(route),
    gatedMessagePresent: Boolean(options.gatedMessage?.trim()),
  };
}
