import type { PageMap } from '../discovery/page-map';
import type { UiInventory } from '../discovery/ui-scan';
import type { DiscoveryResult } from '../discovery/types';
import type { AuthenticationOrchestrationRecord } from '../orchestrator/authentication-integration';
import { isAuthenticationRequiredFromDiscovery } from '../orchestrator/authentication-integration';
import { MANUAL_AUTHENTICATION_REQUIRED_REASON } from '../auth/manual-authentication-gate';
import type { SessionLifecycleReport } from '../auth/session-lifecycle-types';
import {
  applySessionLifecycleToCheckpoints,
  sessionLifecycleHeadline,
} from './authentication-session-lifecycle';
import type { CoverageRecord, CoverageStatus } from './types';
import type {
  AuthenticationCoverageCategoryId,
  AuthenticationCoverageCheckpoint,
  AuthenticationCoverageCountBucket,
  AuthenticationCoverageHeadline,
  AuthenticationCoverageReport,
  AuthenticationCoverageStatus,
} from './authentication-coverage-types';

export type {
  AuthenticationCoverageCategoryId,
  AuthenticationCoverageCheckpoint,
  AuthenticationCoverageCountBucket,
  AuthenticationCoverageHeadline,
  AuthenticationCoverageReport,
  AuthenticationCoverageStatus,
} from './authentication-coverage-types';
export {
  AUTHENTICATION_COVERAGE_CATEGORY_IDS,
  AUTHENTICATION_COVERAGE_STATUSES,
} from './authentication-coverage-types';

const CATEGORY_LABELS: Record<AuthenticationCoverageCategoryId, string> = {
  AUTHENTICATION_DETECTION: 'Authentication detection',
  LOGIN_PAGE: 'Login page discovered',
  USERNAME_FIELD: 'Username / email field observed',
  PASSWORD_FIELD: 'Password field observed',
  LOGIN_ACTION: 'Login executed',
  LOGIN_SUCCESS: 'Login success',
  LOGIN_FAILURE: 'Login failure handling',
  SESSION_VALIDATION: 'Session validation',
  AUTHENTICATED_DISCOVERY: 'Authenticated discovery merge',
  PROTECTED_ROUTES: 'Protected routes (aggregate)',
  PROTECTED_UI: 'Protected UI (aggregate)',
  SESSION_EXPIRATION: 'Session expiration / re-authentication',
  LOGOUT: 'Logout surface',
  MFA_HANDLING: 'MFA handling',
  CAPTCHA_HANDLING: 'CAPTCHA handling',
};

function emptyBucket(): AuthenticationCoverageCountBucket {
  return {
    discovered: 0,
    tested: 0,
    passed: 0,
    failed: 0,
    blocked: 0,
    unknown: 0,
    untested: 0,
  };
}

function bucketFromRecords(records: CoverageRecord[]): AuthenticationCoverageCountBucket {
  const bucket = emptyBucket();
  bucket.discovered = records.length;
  for (const row of records) {
    classifyRecordIntoBucket(row.status, bucket);
  }
  return bucket;
}

function classifyRecordIntoBucket(status: CoverageStatus, bucket: AuthenticationCoverageCountBucket): void {
  switch (status) {
    case 'TESTED':
      bucket.tested += 1;
      bucket.passed += 1;
      break;
    case 'FAILED':
      bucket.tested += 1;
      bucket.failed += 1;
      break;
    case 'BLOCKED':
      bucket.blocked += 1;
      break;
    case 'UNCOVERED':
    case 'SKIPPED':
      bucket.untested += 1;
      break;
    case 'UNTESTABLE':
    case 'NOT APPLICABLE':
      bucket.unknown += 1;
      break;
    default:
      bucket.unknown += 1;
  }
}

function checkpoint(
  id: AuthenticationCoverageCategoryId,
  status: AuthenticationCoverageStatus,
  reason: string
): AuthenticationCoverageCheckpoint {
  return { id, label: CATEGORY_LABELS[id], status, reason };
}

function mapOrchestrationProtectedStatus(
  orchestration: AuthenticationOrchestrationRecord | null
): AuthenticationCoverageStatus {
  if (!orchestration) return 'UNKNOWN';
  switch (orchestration.protectedTesting.status) {
    case 'ENABLED':
      return 'PASS';
    case 'NOT_REQUIRED':
      return 'NOT_APPLICABLE';
    case 'BLOCKED':
      return 'BLOCKED';
    case 'MANUAL_ACTION_REQUIRED':
      return 'BLOCKED';
    default:
      return 'UNKNOWN';
  }
}

export function buildAuthenticationCoverage(input: {
  pageMap: PageMap | null;
  ui: UiInventory | null;
  discovery: DiscoveryResult | null;
  records: CoverageRecord[];
  orchestration: AuthenticationOrchestrationRecord | null;
  seedUrl: string | null;
  sessionLifecycle?: SessionLifecycleReport | null;
}): AuthenticationCoverageReport {
  const authRequired =
    input.orchestration?.authenticationRequired ??
    (input.discovery ? isAuthenticationRequiredFromDiscovery(input.discovery) : false);

  const loginPages =
    input.discovery?.authenticationDiscovery?.filter((row) => row.pageType === 'LOGIN_PAGE') ?? [];
  const loginPageDiscovered = loginPages.length > 0;

  const loginUiPage = loginPageDiscovered ? loginPages[0]?.url : input.pageMap?.pages.find((p) => /login/i.test(p.route))?.url;
  const loginElements = (input.ui?.elements ?? []).filter((el) =>
    loginUiPage ? el.page === loginUiPage : /login/i.test(el.page)
  );
  const hasUsername = loginElements.some(
    (el) =>
      el.inputType === 'email' ||
      el.inputType === 'text' ||
      /user|email/i.test(el.accessibleName ?? '') ||
      /user|email/i.test(el.locator ?? '')
  );
  const hasPassword = loginElements.some((el) => el.inputType === 'password');

  const auth = input.discovery?.auth ?? input.pageMap?.auth;
  const orchestration = input.orchestration;

  const protectedPages =
    input.pageMap?.pages.filter((page) => page.authentication === 'AUTHENTICATED') ?? [];
  const protectedPageUrls = new Set(protectedPages.map((p) => p.url));
  const protectedRouteRecords = input.records.filter(
    (row) => row.kind === 'page' && protectedPageUrls.has(row.page)
  );

  const protectedUiElements = (input.ui?.elements ?? []).filter((el) => el.authentication === 'AUTHENTICATED');
  const protectedUiIds = new Set(protectedUiElements.map((el) => el.elementId));
  const protectedUiRecords = input.records.filter((row) => protectedUiIds.has(row.id));

  const protectedRoutes = bucketFromRecords(protectedRouteRecords);
  const protectedUi = bucketFromRecords(protectedUiRecords);

  const checkpoints: AuthenticationCoverageCheckpoint[] = [];

  checkpoints.push(
    checkpoint(
      'AUTHENTICATION_DETECTION',
      authRequired ? 'PASS' : 'NOT_APPLICABLE',
      authRequired
        ? 'Authentication surface or gated content was observed during discovery.'
        : 'No authentication requirement was observed for this target.'
    )
  );

  checkpoints.push(
    checkpoint(
      'LOGIN_PAGE',
      !authRequired ? 'NOT_APPLICABLE' : loginPageDiscovered ? 'PASS' : 'UNKNOWN',
      loginPageDiscovered
        ? `Login page evidence recorded (${loginPages.length} row(s)).`
        : authRequired
          ? 'Authentication is required but no LOGIN_PAGE row was recorded.'
          : 'Not applicable without authentication.'
    )
  );

  checkpoints.push(
    checkpoint(
      'USERNAME_FIELD',
      !authRequired ? 'NOT_APPLICABLE' : hasUsername ? 'PASS' : loginPageDiscovered ? 'UNKNOWN' : 'UNTESTED',
      hasUsername
        ? 'Username/email control observed on the login surface.'
        : 'Username/email control was not observed in UI scan evidence.'
    )
  );

  checkpoints.push(
    checkpoint(
      'PASSWORD_FIELD',
      !authRequired ? 'NOT_APPLICABLE' : hasPassword ? 'PASS' : loginPageDiscovered ? 'UNKNOWN' : 'UNTESTED',
      hasPassword
        ? 'Password control observed on the login surface.'
        : 'Password control was not observed in UI scan evidence.'
    )
  );

  const credsSupplied =
    orchestration?.credentialsSource === 'env' || orchestration?.credentialsSource === 'interactive';
  const loginAttempted = Boolean(auth?.attempted ?? orchestration?.loginAttempted);
  const loginSucceeded = Boolean(auth?.succeeded ?? orchestration?.loginSucceeded);

  let loginActionStatus: AuthenticationCoverageStatus = 'NOT_APPLICABLE';
  if (authRequired) {
    if (loginSucceeded) loginActionStatus = 'PASS';
    else if (loginAttempted) loginActionStatus = 'FAIL';
    else if (!credsSupplied) loginActionStatus = 'BLOCKED';
    else loginActionStatus = 'UNTESTED';
  }
  checkpoints.push(
    checkpoint(
      'LOGIN_ACTION',
      loginActionStatus,
      authRequired
        ? loginAttempted
          ? 'Observed login form submit was attempted.'
          : credsSupplied
            ? 'Credentials were present but login was not attempted.'
            : orchestration?.protectedTesting.reason ?? 'Login was not executed — credentials unavailable.'
        : 'Not applicable without authentication.'
    )
  );

  checkpoints.push(
    checkpoint(
      'LOGIN_SUCCESS',
      !authRequired ? 'NOT_APPLICABLE' : loginSucceeded ? 'PASS' : loginAttempted ? 'FAIL' : 'BLOCKED',
      loginSucceeded
        ? 'Login verification succeeded.'
        : authRequired
          ? auth?.reason ?? orchestration?.authReason ?? 'Login did not succeed.'
          : 'Not applicable without authentication.'
    )
  );

  checkpoints.push(
    checkpoint(
      'LOGIN_FAILURE',
      !authRequired
        ? 'NOT_APPLICABLE'
        : loginAttempted && !loginSucceeded
          ? 'FAIL'
          : loginSucceeded
            ? 'NOT_APPLICABLE'
            : 'UNTESTED',
      loginAttempted && !loginSucceeded
        ? `Login failure recorded: ${auth?.reason ?? orchestration?.authReason ?? 'unknown'}. Protected checks stay BLOCKED — not product FAIL.`
        : 'No failed login attempt to evaluate.'
    )
  );

  checkpoints.push(
    checkpoint(
      'SESSION_VALIDATION',
      !authRequired
        ? 'NOT_APPLICABLE'
        : loginSucceeded
          ? 'PASS'
          : orchestration?.caseId === 'CREDENTIALS_UNAVAILABLE'
            ? 'BLOCKED'
            : 'UNTESTED',
      loginSucceeded
        ? 'Session validation succeeded during discovery login verification.'
        : 'Session was not validated — no successful authenticated session.'
    )
  );

  const authedDiscovered = protectedPages.length > 0;
  checkpoints.push(
    checkpoint(
      'AUTHENTICATED_DISCOVERY',
      !authRequired
        ? 'NOT_APPLICABLE'
        : loginSucceeded && authedDiscovered
          ? 'PASS'
          : loginSucceeded
            ? 'UNKNOWN'
            : mapOrchestrationProtectedStatus(orchestration),
      loginSucceeded && authedDiscovered
        ? `${protectedPages.length} protected route(s) merged into discovery inventory.`
        : orchestration?.protectedTesting.reason ?? 'Authenticated discovery did not merge protected routes.'
    )
  );

  checkpoints.push(
    checkpoint(
      'PROTECTED_ROUTES',
      !authRequired
        ? 'NOT_APPLICABLE'
        : protectedRoutes.discovered === 0
          ? 'UNKNOWN'
          : protectedRoutes.blocked + protectedRoutes.untested + protectedRoutes.unknown > 0
            ? 'BLOCKED'
            : protectedRoutes.failed > 0
              ? 'FAIL'
              : protectedRoutes.tested === protectedRoutes.discovered
                ? 'PASS'
                : 'UNTESTED',
      `Discovered ${protectedRoutes.discovered}; tested ${protectedRoutes.tested}; passed ${protectedRoutes.passed}; failed ${protectedRoutes.failed}; blocked ${protectedRoutes.blocked}; unknown ${protectedRoutes.unknown}; untested ${protectedRoutes.untested}.`
    )
  );

  checkpoints.push(
    checkpoint(
      'PROTECTED_UI',
      !authRequired
        ? 'NOT_APPLICABLE'
        : protectedUi.discovered === 0
          ? 'UNKNOWN'
          : protectedUi.blocked + protectedUi.untested + protectedUi.unknown > 0
            ? 'BLOCKED'
            : protectedUi.failed > 0
              ? 'FAIL'
              : protectedUi.tested === protectedUi.discovered && protectedUi.discovered > 0
                ? 'PASS'
                : 'UNTESTED',
      `Discovered ${protectedUi.discovered}; tested ${protectedUi.tested}; passed ${protectedUi.passed}; failed ${protectedUi.failed}; blocked ${protectedUi.blocked}; unknown ${protectedUi.unknown}; untested ${protectedUi.untested}.`
    )
  );

  const reauthPolicy = orchestration?.reauthenticateOnExpire ?? true;
  checkpoints.push(
    checkpoint(
      'SESSION_EXPIRATION',
      !authRequired ? 'NOT_APPLICABLE' : reauthPolicy ? 'UNTESTED' : 'NOT_APPLICABLE',
      authRequired
        ? reauthPolicy
          ? 'Re-authentication on expire is enabled by policy; no session-expiry execution evidence in this run.'
          : 'Re-authentication policy is disabled in configuration.'
        : 'Not applicable without authentication.'
    )
  );

  const logoutObserved =
    (input.ui?.elements ?? []).some((el) => /logout|sign[\s-]?out/i.test(el.accessibleName ?? el.evidence ?? '')) ||
    Boolean(input.discovery?.pages.some((p) => (p.navigationRegions ?? []).length > 0));
  checkpoints.push(
    checkpoint(
      'LOGOUT',
      !authRequired ? 'NOT_APPLICABLE' : logoutObserved ? 'UNTESTED' : 'UNKNOWN',
      logoutObserved
        ? 'Logout/sign-out control observed; automated logout flow was not executed in this coverage pass.'
        : 'No logout/sign-out control observed in discovery evidence.'
    )
  );

  const manualAuthGate =
    orchestration?.manualAuthenticationRequired ||
    orchestration?.caseId === 'MFA_REQUIRED' ||
    orchestration?.caseId === 'CAPTCHA_REQUIRED' ||
    orchestration?.caseId === 'MANUAL_AUTHENTICATION_REQUIRED';

  checkpoints.push(
    checkpoint(
      'MFA_HANDLING',
      orchestration?.caseId === 'MFA_REQUIRED' ||
        orchestration?.caseId === 'MANUAL_AUTHENTICATION_REQUIRED' ||
        orchestration?.manualGateKind === 'MFA' ||
        orchestration?.manualGateKind === 'OTP' ||
        orchestration?.manualGateKind === 'AUTHENTICATOR'
        ? 'BLOCKED'
        : 'NOT_APPLICABLE',
      manualAuthGate &&
        (orchestration?.manualGateKind === 'MFA' ||
          orchestration?.manualGateKind === 'OTP' ||
          orchestration?.manualGateKind === 'AUTHENTICATOR' ||
          orchestration?.caseId === 'MFA_REQUIRED' ||
          orchestration?.caseId === 'MANUAL_AUTHENTICATION_REQUIRED')
        ? `${MANUAL_AUTHENTICATION_REQUIRED_REASON} Automated MFA/OTP bypass is not performed.`
        : 'No MFA gate recorded for this run.'
    )
  );

  checkpoints.push(
    checkpoint(
      'CAPTCHA_HANDLING',
      orchestration?.caseId === 'CAPTCHA_REQUIRED' || orchestration?.manualGateKind === 'CAPTCHA'
        ? 'BLOCKED'
        : 'NOT_APPLICABLE',
      orchestration?.caseId === 'CAPTCHA_REQUIRED' || orchestration?.manualGateKind === 'CAPTCHA'
        ? `${MANUAL_AUTHENTICATION_REQUIRED_REASON} Automated CAPTCHA bypass is not performed.`
        : 'No CAPTCHA gate recorded for this run.'
    )
  );

  applySessionLifecycleToCheckpoints(checkpoints, input.sessionLifecycle ?? null);
  const lifecycleNote = sessionLifecycleHeadline(input.sessionLifecycle ?? null);

  const headline: AuthenticationCoverageHeadline[] = [
    {
      label: 'Login detected',
      status: authRequired ? 'PASS' : 'NOT_APPLICABLE',
    },
    {
      label: 'Credentials supplied',
      status: !authRequired ? 'NOT_APPLICABLE' : credsSupplied ? 'PASS' : 'BLOCKED',
      detail: orchestration?.credentialsSource ?? 'none',
    },
    {
      label: 'Login executed',
      status: loginActionStatus,
    },
    {
      label: 'Login verified',
      status: !authRequired ? 'NOT_APPLICABLE' : loginSucceeded ? 'PASS' : loginAttempted ? 'FAIL' : 'BLOCKED',
    },
    {
      label: 'Protected routes discovered',
      status: protectedRoutes.discovered > 0 ? 'PASS' : authRequired ? 'UNKNOWN' : 'NOT_APPLICABLE',
      detail: String(protectedRoutes.discovered),
    },
    {
      label: 'Protected routes tested',
      status:
        protectedRoutes.discovered === 0
          ? 'NOT_APPLICABLE'
          : protectedRoutes.tested > 0
            ? 'PASS'
            : 'UNTESTED',
      detail: String(protectedRoutes.tested),
    },
    {
      label: 'Protected routes blocked',
      status: protectedRoutes.blocked > 0 ? 'BLOCKED' : 'NOT_APPLICABLE',
      detail: String(protectedRoutes.blocked),
    },
  ];

  const lifecycle = input.sessionLifecycle ?? null;
  const hasResidualGaps =
    authRequired &&
    (checkpoints.some(
      (row) =>
        row.status === 'BLOCKED' ||
        row.status === 'FAIL' ||
        row.status === 'UNKNOWN' ||
        row.status === 'UNTESTED'
    ) ||
      protectedRoutes.untested + protectedRoutes.blocked + protectedRoutes.unknown > 0 ||
      protectedUi.untested + protectedUi.blocked + protectedUi.unknown > 0 ||
      !loginSucceeded ||
      (lifecycle?.failCount ?? 0) > 0);

  if (lifecycleNote && lifecycle) {
    headline.unshift({
      label: 'Session lifecycle',
      status:
        lifecycle.failCount > 0
          ? 'FAIL'
          : lifecycle.passCount > 0
            ? 'PASS'
            : authRequired
              ? 'UNTESTED'
              : 'NOT_APPLICABLE',
      detail: lifecycleNote,
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    seedUrl: input.seedUrl,
    authenticationRequired: authRequired,
    checkpoints,
    protectedRoutes,
    protectedUi,
    headline,
    sessionLifecycle: lifecycle?.scenarios,
    sessionLifecycleSummary: lifecycle
      ? {
          passCount: lifecycle.passCount,
          failCount: lifecycle.failCount,
          notTestedCount: lifecycle.notTestedCount,
          safeLogoutExecuted: lifecycle.safeLogoutExecuted,
        }
      : undefined,
    hasResidualGaps,
    claimsCompleteAuthenticationCoverage: false,
  };
}
