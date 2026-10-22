import type { Page } from '@playwright/test';
import { classifyPageAccess, observeLoginWall } from '../discovery/auth-session';
import type { AuthSiteDetection, AuthSiteKind } from './types';

/**
 * Read-only site authentication classification. Delegates to the existing discovery
 * auth-session helpers (detectLoginForm / observeLoginWall / classifyPageAccess) —
 * no second form-detection implementation, no submits, no state changes.
 */
export async function detectSiteAuth(
  page: Page,
  options: { authenticatedSession: boolean }
): Promise<AuthSiteDetection> {
  const pageUrl = page.url();
  let wall: { loginForm: boolean; gatedMessage: string | null };
  let error: string | undefined;
  try {
    wall = await observeLoginWall(page);
  } catch (err) {
    wall = { loginForm: false, gatedMessage: null };
    error = err instanceof Error ? err.message : String(err);
  }

  const access = classifyPageAccess({
    error,
    loginForm: wall.loginForm,
    gatedMessage: wall.gatedMessage,
    pageUrl,
    authenticatedSession: options.authenticatedSession,
  });

  const siteKind: AuthSiteKind =
    access === 'error' ? 'unknown' : access === 'public' ? 'public' : 'authenticated';

  let reason: string;
  if (access === 'error') {
    reason = `Page could not be evaluated (${error ?? 'unknown error'}) — authentication state is unknown`;
  } else if (access === 'gated') {
    reason = wall.gatedMessage
      ? `Login wall observed (${wall.gatedMessage}) — authentication is required`
      : 'Login form observed — authentication is required';
  } else if (access === 'authenticated') {
    reason = 'Page is reachable with the current session and shows no login wall';
  } else if (wall.loginForm) {
    reason = 'Login form observed on a login-surface URL — site has an authentication surface';
  } else {
    reason = 'No login form or login wall observed';
  }

  return { siteKind, loginFormObserved: wall.loginForm, gatedMessage: wall.gatedMessage, pageUrl, reason };
}
