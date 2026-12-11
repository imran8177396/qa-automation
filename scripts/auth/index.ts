export {
  AUTH_SITE_KINDS,
  AUTH_SESSION_STATUSES,
  type AuthConfigSection,
  type AuthCredentials,
  type AuthSessionSnapshot,
  type AuthSessionStatus,
  type AuthSiteDetection,
  type AuthSiteKind,
  type CredentialAvailability,
  type StoredSessionInfo,
  type StoredSessionValidity,
} from './types';
export {
  AUTH_CREDENTIAL_ENV,
  AUTH_LOGIN_URL_ENV,
  DEFAULT_SESSION_PROFILE,
  resolveAuthConfig,
  sanitizeSessionProfile,
  type AuthConfig,
} from './config';
export { envCredentialProvider, type CredentialProvider } from './credentials';
export {
  classifyStoredSession,
  clearStoredSession,
  contextOptionsWithSession,
  loadStoredSession,
  persistStoredSession,
  sessionArtifactPath,
  type StorageState,
} from './session';
export { detectSiteAuth } from './detector';
export { createAuthEngine, type AuthEngine, type AuthEngineOptions } from './engine';
export {
  PAGE_AUTHENTICATION_STATUSES,
  PAGE_AUTH_TYPES,
  type AuthPageEvidenceSummary,
  type NormalizedPageAuthentication,
  type PageAuthenticationStatus,
  type PageAuthType,
} from './discovery-types';
export {
  collectAuthPageEvidence,
  isLikelyLoginRoutePath,
  routePathFromUrl,
} from './page-evidence';
export {
  buildNormalizedPageAuthentication,
  classifyPageAuthentication,
  hasCompleteLoginFormEvidence,
} from './page-classification';
export { discoverPageAuthentication } from './discover-page-auth';
export { detectLoginForm, resolveVisibleLoginForm, type ObservedLoginForm } from './login-locators';
export {
  DEFAULT_LOGIN_FAILURE_PATTERNS,
  compileLoginFailurePatterns,
  detectLoginFailure,
  type LoginFailureCategory,
  type LoginFailurePattern,
} from './login-failure-patterns';
export { verifyAuthenticationAfterLogin } from './login-verifier';
export {
  SESSION_LIFECYCLE_SCENARIO_IDS,
  SESSION_LIFECYCLE_LABELS,
  type SessionLifecycleReport,
  type SessionLifecycleScenarioId,
  type SessionLifecycleScenarioResult,
  type SessionLifecycleStatus,
} from './session-lifecycle-types';
export {
  canSafelyExecuteLogout,
  runSessionLifecycleChecks,
  buildBlockedSessionLifecycleReport,
  FIXTURE_SESSION_COOKIE,
  type SessionLifecycleRunOptions,
} from './session-lifecycle-runner';
export { runSessionLifecycleStage, readSessionLifecycleReport } from './run-session-lifecycle';
export {
  sanitizeAuthAttemptForPersistence,
  sanitizeDiscoveryForPersistence,
  sanitizeOrchestrationForPersistence,
} from './sanitize-persistence';
export {
  MANUAL_AUTHENTICATION_ENV,
  MANUAL_AUTHENTICATION_REQUIRED_REASON,
  announceManualAuthenticationRequired,
  blockedResultForManualGate,
  detectManualAuthenticationGateFromText,
  detectManualAuthenticationGateOnPage,
  manualAuthenticationCompletionEnabled,
  manualAuthenticationWaitTimeoutMs,
  waitForManualAuthenticationCompletion,
  type ManualAuthenticationGate,
  type ManualAuthenticationGateKind,
} from './manual-authentication-gate';
export { executeLogin, type ExecuteLoginOptions } from './login-handler';
export {
  loginResultToAuthAttempt,
  type LoginExecutionEvidence,
  type LoginExecutionResult,
  type LoginExecutionStatus,
} from './login-result';
export {
  AUTHENTICATION_VERIFICATION_STATUSES,
  PROTECTED_FEATURE_BLOCKED_REASON,
  type AuthenticationVerificationRecord,
  type AuthenticationVerificationStatus,
  type AuthSuccessIndicatorConfig,
} from './verification-types';
export {
  decideAuthenticationVerification,
  executionIdFromEnv,
  protectedFeatureOutcome,
  runAuthenticationVerification,
  verificationStatusFromStoredSession,
} from './verification-engine';
export { SUCCESS_INDICATOR_IDS, FAILURE_INDICATOR_IDS } from './verification-signals';
export {
  createAuthContextLifecycle,
  type AuthContextLifecycleOptions,
  type AuthContextPhase,
  type OpenAuthenticatedContextResult,
} from './context-lifecycle';
export {
  readSessionBinding,
  resolveBoundStorageStatePath,
  persistSessionWithBinding,
  type SessionBindingRecord,
} from './session-binding';
