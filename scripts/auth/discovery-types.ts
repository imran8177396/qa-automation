/**
 * Normalized authentication discovery records — safe for discovery.json / inventory JSON.
 * Evidence is boolean flags only; never credential or field values.
 */

export const PAGE_AUTHENTICATION_STATUSES = ['PUBLIC', 'AUTHENTICATED', 'UNKNOWN'] as const;
export type PageAuthenticationStatus = (typeof PAGE_AUTHENTICATION_STATUSES)[number];

export const PAGE_AUTH_TYPES = [
  'LOGIN_PAGE',
  'AUTHENTICATED_PAGE',
  'PUBLIC_PAGE',
  'PROTECTED',
  'UNKNOWN',
] as const;
export type PageAuthType = (typeof PAGE_AUTH_TYPES)[number];

/** Observed authentication-related controls (presence only). */
export interface AuthPageEvidenceSummary {
  passwordInput: boolean;
  usernameInput: boolean;
  emailInput: boolean;
  loginOrSignInButton: boolean;
  submitButton: boolean;
  rememberMe: boolean;
  forgotPasswordLink: boolean;
  accountOrProfileControl: boolean;
  logoutOrSignOutControl: boolean;
  loginFormObserved: boolean;
  /** Path matches a common login route pattern — weak signal, never sufficient alone. */
  likelyLoginRoute: boolean;
  gatedMessagePresent: boolean;
}

/** Per-page discovery record (conceptual shape for inventory and reports). */
export interface NormalizedPageAuthentication {
  url: string;
  route: string;
  authentication: PageAuthenticationStatus;
  pageType: PageAuthType;
  evidence: AuthPageEvidenceSummary;
  reason: string;
}
