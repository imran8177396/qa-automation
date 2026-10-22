export const AUTHENTICATION_COVERAGE_CATEGORY_IDS = [
  'AUTHENTICATION_DETECTION',
  'LOGIN_PAGE',
  'USERNAME_FIELD',
  'PASSWORD_FIELD',
  'LOGIN_ACTION',
  'LOGIN_SUCCESS',
  'LOGIN_FAILURE',
  'SESSION_VALIDATION',
  'AUTHENTICATED_DISCOVERY',
  'PROTECTED_ROUTES',
  'PROTECTED_UI',
  'SESSION_EXPIRATION',
  'LOGOUT',
  'MFA_HANDLING',
  'CAPTCHA_HANDLING',
] as const;

export type AuthenticationCoverageCategoryId = (typeof AUTHENTICATION_COVERAGE_CATEGORY_IDS)[number];

export const AUTHENTICATION_COVERAGE_STATUSES = [
  'PASS',
  'FAIL',
  'BLOCKED',
  'SKIPPED_WITH_REASON',
  'NOT_APPLICABLE',
  'UNTESTED',
  'UNKNOWN',
] as const;

export type AuthenticationCoverageStatus = (typeof AUTHENTICATION_COVERAGE_STATUSES)[number];

export interface AuthenticationCoverageCountBucket {
  discovered: number;
  tested: number;
  passed: number;
  failed: number;
  blocked: number;
  unknown: number;
  untested: number;
}

export interface AuthenticationCoverageCheckpoint {
  id: AuthenticationCoverageCategoryId;
  label: string;
  status: AuthenticationCoverageStatus;
  reason: string;
}

export interface AuthenticationCoverageHeadline {
  label: string;
  status: AuthenticationCoverageStatus;
  detail?: string;
}

export interface AuthenticationCoverageReport {
  generatedAt: string;
  seedUrl: string | null;
  authenticationRequired: boolean;
  checkpoints: AuthenticationCoverageCheckpoint[];
  protectedRoutes: AuthenticationCoverageCountBucket;
  protectedUi: AuthenticationCoverageCountBucket;
  headline: AuthenticationCoverageHeadline[];
  sessionLifecycle?: import('../auth/session-lifecycle-types').SessionLifecycleScenarioResult[];
  sessionLifecycleSummary?: {
    passCount: number;
    failCount: number;
    notTestedCount: number;
    safeLogoutExecuted: boolean;
  };
  hasResidualGaps: boolean;
  claimsCompleteAuthenticationCoverage: false;
}
