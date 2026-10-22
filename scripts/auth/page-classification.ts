import type { PageAccess } from '../discovery/types';
import type {
  AuthPageEvidenceSummary,
  NormalizedPageAuthentication,
  PageAuthenticationStatus,
  PageAuthType,
} from './discovery-types';
import { routePathFromUrl } from './page-evidence';

export function hasCompleteLoginFormEvidence(evidence: AuthPageEvidenceSummary): boolean {
  const identity = evidence.usernameInput || evidence.emailInput;
  const submit = evidence.loginOrSignInButton || evidence.submitButton;
  return evidence.passwordInput && identity && submit;
}

export interface ClassifyPageAuthInput {
  pageUrl: string;
  access: PageAccess;
  authenticatedSession: boolean;
  evidence: AuthPageEvidenceSummary;
  gatedMessage?: string | null;
  loadError?: string;
}

/**
 * Evidence-based page authentication classification.
 * URL segments such as /dashboard or /admin never alone imply PROTECTED or AUTHENTICATED.
 */
export function classifyPageAuthentication(input: ClassifyPageAuthInput): Omit<
  NormalizedPageAuthentication,
  'url' | 'route'
> {
  const { evidence, access, authenticatedSession, loadError } = input;
  const gated = access === 'gated' || evidence.gatedMessagePresent;

  if (loadError || access === 'error') {
    return {
      authentication: 'UNKNOWN',
      pageType: 'UNKNOWN',
      evidence,
      reason: loadError
        ? `Page load failed (${loadError}) — authentication state is unknown`
        : 'Page access could not be classified — authentication state is unknown',
    };
  }

  const loginSurface =
    evidence.loginFormObserved || hasCompleteLoginFormEvidence(evidence);

  let pageType: PageAuthType;
  let authentication: PageAuthenticationStatus;
  let reason: string;

  if (gated) {
    pageType = 'PROTECTED';
    authentication = 'UNKNOWN';
    reason = input.gatedMessage
      ? `Login wall observed (${input.gatedMessage}) — content requires authentication`
      : 'Login form on a non-public surface — content requires authentication';
  } else if (loginSurface) {
    pageType = 'LOGIN_PAGE';
    authentication = 'PUBLIC';
    reason = evidence.loginFormObserved
      ? 'Observed username/password/submit login form on the page'
      : 'Password, identity field, and submit/login control observed together';
  } else if (access === 'authenticated' && authenticatedSession) {
    authentication = 'AUTHENTICATED';
    const memberEvidence =
      evidence.logoutOrSignOutControl ||
      evidence.accountOrProfileControl ||
      (!evidence.passwordInput && !evidence.loginFormObserved);
    pageType = memberEvidence ? 'PROTECTED' : 'AUTHENTICATED_PAGE';
    reason = evidence.logoutOrSignOutControl
      ? 'Authenticated session with logout/sign-out control observed'
      : evidence.accountOrProfileControl
        ? 'Authenticated session with account/profile navigation observed'
        : 'Authenticated session with no login wall on this page';
  } else if (access === 'public') {
    authentication = 'PUBLIC';
    pageType = 'PUBLIC_PAGE';
    reason = evidence.likelyLoginRoute
      ? 'Public page — login-like URL segment present but no login form evidence on the page'
      : 'No login wall or complete login form observed';
  } else {
    authentication = 'UNKNOWN';
    pageType = 'UNKNOWN';
    reason = 'Insufficient authentication evidence to classify this page';
  }

  return { authentication, pageType, evidence, reason };
}

export function buildNormalizedPageAuthentication(input: ClassifyPageAuthInput): NormalizedPageAuthentication {
  const classified = classifyPageAuthentication(input);
  const url = input.pageUrl;
  return {
    url,
    route: routePathFromUrl(url),
    ...classified,
  };
}
