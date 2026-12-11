import type { Page } from '@playwright/test';
import type { ManualAuthenticationGateKind } from '../auth/manual-authentication-gate';
import type { DiscoveryCredentials } from './credentials';
import { executeLogin } from '../auth/login-handler';
import { loginResultToAuthAttempt } from '../auth/login-result';

export {
  detectLoginForm,
  observeLoginWall,
  type ObservedLoginForm,
} from '../auth/login-locators';

export interface AuthAttempt {
  attempted: boolean;
  succeeded: boolean;
  reason: string;
  loginPageUrl?: string;
  afterUrl?: string;
  manualAuthenticationRequired?: boolean;
  manualGateKind?: ManualAuthenticationGateKind;
}

function pathLooksLikeLogin(url: string): boolean {
  try {
    const { pathname } = new URL(url);
    return pathname === '/' || /login|signin|sign-in|index(\.html)?$/i.test(pathname);
  } catch {
    return false;
  }
}

export function classifyPageAccess(input: {
  error?: string;
  loginForm: boolean;
  gatedMessage: string | null;
  pageUrl: string;
  authenticatedSession: boolean;
}): 'public' | 'authenticated' | 'gated' | 'error' {
  if (input.error) return 'error';
  if (input.loginForm && !pathLooksLikeLogin(input.pageUrl) && (input.gatedMessage || !input.authenticatedSession)) {
    return 'gated';
  }
  if (input.authenticatedSession && !input.loginForm) return 'authenticated';
  return 'public';
}

/**
 * Discovery-session bootstrap only. Not authorize() for generated checks.
 * Delegates to scripts/auth/login-handler executeLogin().
 */
export async function tryDiscoveryLogin(page: Page, credentials: DiscoveryCredentials): Promise<AuthAttempt> {
  const result = await executeLogin(page, credentials);
  return loginResultToAuthAttempt(result);
}

export function authWithoutCredentials(loginFormObserved: boolean): AuthAttempt {
  if (!loginFormObserved) {
    return {
      attempted: false,
      succeeded: false,
      reason: 'No login form was observed on the seed page',
    };
  }
  return {
    attempted: false,
    succeeded: false,
    reason:
      'Login form observed; QA_USERNAME/QA_PASSWORD are not set — only unauthenticated pages were crawled. Behind-auth catalog items were not invented',
  };
}
