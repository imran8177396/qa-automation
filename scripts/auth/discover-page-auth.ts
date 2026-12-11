import type { Page } from '@playwright/test';
import type { PageAccess } from '../discovery/types';
import { observeLoginWall } from '../discovery/auth-session';
import type { NormalizedPageAuthentication } from './discovery-types';
import { buildNormalizedPageAuthentication } from './page-classification';
import { collectAuthPageEvidence } from './page-evidence';

/**
 * Discovery-time authentication inspection for one crawled page.
 * Read-only — no credential entry or form submission.
 */
export async function discoverPageAuthentication(input: {
  page: Page;
  pageUrl: string;
  access: PageAccess;
  authenticatedSession: boolean;
  loadError?: string;
}): Promise<NormalizedPageAuthentication> {
  const wall = input.loadError
    ? { loginForm: false, gatedMessage: null as string | null }
    : await observeLoginWall(input.page).catch(() => ({ loginForm: false, gatedMessage: null }));

  const evidence = input.loadError
    ? {
        passwordInput: false,
        usernameInput: false,
        emailInput: false,
        loginOrSignInButton: false,
        submitButton: false,
        rememberMe: false,
        forgotPasswordLink: false,
        accountOrProfileControl: false,
        logoutOrSignOutControl: false,
        loginFormObserved: false,
        likelyLoginRoute: false,
        gatedMessagePresent: false,
      }
    : await collectAuthPageEvidence(input.page, { gatedMessage: wall.gatedMessage });

  return buildNormalizedPageAuthentication({
    pageUrl: input.pageUrl,
    access: input.access,
    authenticatedSession: input.authenticatedSession,
    evidence,
    gatedMessage: wall.gatedMessage,
    loadError: input.loadError,
  });
}
