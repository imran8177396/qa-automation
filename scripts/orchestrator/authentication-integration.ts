import fs from 'fs';
import { loadConfig } from '../lib/load-config';
import { PATHS } from '../lib/paths';
import { readJsonIfExists, writeJson } from '../discovery/write-json';
import type { AuthAttempt } from '../discovery/auth-session';
import type { DiscoveryResult } from '../discovery/types';
import type { CredentialSource } from '../auth/credential-resolver';
import { CREDENTIALS_UNAVAILABLE_REASON } from '../auth/credential-resolver';
import { PROTECTED_FEATURE_BLOCKED_REASON } from '../auth/verification-types';
import type { AuthenticationVerificationRecord } from '../auth/verification-types';
import { resolveAuthConfig } from '../auth/config';
import { sanitizeOrchestrationForPersistence } from '../auth/sanitize-persistence';
import {
  detectManualAuthenticationGateFromText,
  MANUAL_AUTHENTICATION_REQUIRED_REASON,
  type ManualAuthenticationGateKind,
} from '../auth/manual-authentication-gate';

export const AUTHENTICATION_LIFECYCLE = [
  'PRE-FLIGHT',
  'PUBLIC DISCOVERY',
  'AUTHENTICATION DETECTION',
  'AUTHENTICATION IF REQUIRED',
  'LOGIN VERIFICATION',
  'AUTHENTICATED DISCOVERY',
  'MERGE PUBLIC + AUTHENTICATED INVENTORY',
] as const;

export type AuthenticationOrchestrationCaseId =
  | 'NO_AUTHENTICATION'
  | 'AUTHENTICATED'
  | 'INTERACTIVE_AUTHENTICATED'
  | 'CREDENTIALS_UNAVAILABLE'
  | 'LOGIN_FAILED'
  | 'MFA_REQUIRED'
  | 'CAPTCHA_REQUIRED'
  | 'MANUAL_AUTHENTICATION_REQUIRED';

export type ProtectedTestingStatus =
  | 'NOT_REQUIRED'
  | 'ENABLED'
  | 'BLOCKED'
  | 'MANUAL_ACTION_REQUIRED';

export interface AuthenticationOrchestrationRecord {
  generatedAt: string;
  seedUrl: string;
  lifecycle: readonly string[];
  caseId: AuthenticationOrchestrationCaseId;
  caseLabel: string;
  authenticationRequired: boolean;
  credentialsSource: CredentialSource;
  loginAttempted: boolean;
  loginSucceeded: boolean;
  verificationStatus: string | null;
  protectedTesting: {
    status: ProtectedTestingStatus;
    reason: string;
  };
  publicTestingContinues: true;
  reauthenticateOnExpire: boolean;
  authReason: string | null;
  manualAuthenticationRequired: boolean;
  manualGateKind: ManualAuthenticationGateKind | null;
}

function orchestrationCaseForManualGate(kind: ManualAuthenticationGateKind): AuthenticationOrchestrationCaseId {
  if (kind === 'CAPTCHA') return 'CAPTCHA_REQUIRED';
  if (kind === 'OTP' || kind === 'AUTHENTICATOR' || kind === 'MANUAL_VERIFICATION') {
    return 'MANUAL_AUTHENTICATION_REQUIRED';
  }
  return 'MFA_REQUIRED';
}

function manualGateLabel(kind: ManualAuthenticationGateKind): string {
  switch (kind) {
    case 'CAPTCHA':
      return 'Case 7 — CAPTCHA detected';
    case 'OTP':
      return 'Case 8 — OTP / verification code required';
    case 'AUTHENTICATOR':
      return 'Case 9 — Authenticator approval required';
    case 'MANUAL_VERIFICATION':
      return 'Case 10 — Manual verification required';
    default:
      return 'Case 6 — MFA required';
  }
}

export function isAuthenticationRequiredFromDiscovery(discovery: DiscoveryResult): boolean {
  if (discovery.auth?.attempted) return true;
  const rows = discovery.authenticationDiscovery ?? [];
  if (rows.some((row) => row.pageType === 'LOGIN_PAGE')) return true;
  if (discovery.pages.some((page) => page.access === 'gated')) return true;
  if (rows.some((row) => row.authentication === 'AUTHENTICATED' || row.authentication === 'UNKNOWN')) {
    if (rows.some((row) => row.pageType === 'PROTECTED' || row.pageType === 'LOGIN_PAGE')) return true;
  }
  return false;
}

function manualGateFromVerification(
  verification?: AuthenticationVerificationRecord
): ManualAuthenticationGateKind | null {
  if (!verification) return null;
  const blob = [verification.reason, ...(verification.failureIndicators ?? [])].join('\n');
  return detectManualAuthenticationGateFromText(blob)?.kind ?? null;
}

function manualGateFromAuth(auth?: AuthAttempt): ManualAuthenticationGateKind | null {
  if (auth?.manualGateKind) return auth.manualGateKind;
  if (!auth?.reason) return null;
  return detectManualAuthenticationGateFromText(auth.reason)?.kind ?? null;
}

export function buildAuthenticationOrchestration(input: {
  discovery: DiscoveryResult;
  credentialsSource: CredentialSource;
  auth?: AuthAttempt;
  verification?: AuthenticationVerificationRecord;
}): AuthenticationOrchestrationRecord {
  const config = loadConfig();
  const authConfig = resolveAuthConfig(config.auth, config.urls.login);
  const authenticationRequired = isAuthenticationRequiredFromDiscovery(input.discovery);
  const auth = input.auth ?? input.discovery.auth;
  const verification = input.verification;
  const loginAttempted = Boolean(auth?.attempted);
  const loginSucceeded = Boolean(auth?.succeeded);
  const manualGateKind =
    manualGateFromAuth(auth) ??
    manualGateFromVerification(verification) ??
    (auth?.reason ? detectManualAuthenticationGateFromText(auth.reason)?.kind ?? null : null);
  const manualAuthenticationRequired = Boolean(
    auth?.manualAuthenticationRequired || (manualGateKind && !loginSucceeded)
  );

  let caseId: AuthenticationOrchestrationCaseId = 'NO_AUTHENTICATION';
  let protectedStatus: ProtectedTestingStatus = 'NOT_REQUIRED';
  let protectedReason = 'No authentication surface was required for this target.';
  let caseLabel = 'Case 1 — No authentication';
  let verificationStatus: string | null = verification?.status ?? null;

  if (authenticationRequired) {
    if (loginSucceeded) {
      caseId =
        input.credentialsSource === 'interactive' ? 'INTERACTIVE_AUTHENTICATED' : 'AUTHENTICATED';
      protectedStatus = 'ENABLED';
      protectedReason = 'Authenticated discovery merged; protected checks may run with session binding.';
      caseLabel =
        input.credentialsSource === 'interactive'
          ? 'Case 3 — Authentication detected + interactive credentials'
          : 'Case 2 — Authentication detected + credentials available';
    } else if (manualGateKind && manualAuthenticationRequired) {
      caseId = orchestrationCaseForManualGate(manualGateKind);
      protectedStatus = 'BLOCKED';
      protectedReason = MANUAL_AUTHENTICATION_REQUIRED_REASON;
      caseLabel = manualGateLabel(manualGateKind);
      verificationStatus = 'BLOCKED';
    } else if (loginAttempted && !loginSucceeded) {
      caseId = 'LOGIN_FAILED';
      protectedStatus = 'BLOCKED';
      protectedReason = auth?.reason || PROTECTED_FEATURE_BLOCKED_REASON;
      caseLabel = 'Case 5 — Login failed';
    } else if (input.credentialsSource === 'none') {
      caseId = 'CREDENTIALS_UNAVAILABLE';
      protectedStatus = 'BLOCKED';
      protectedReason = CREDENTIALS_UNAVAILABLE_REASON;
      caseLabel = 'Case 4 — Authentication detected + credentials unavailable';
    } else {
      caseId = 'LOGIN_FAILED';
      protectedStatus = 'BLOCKED';
      protectedReason = auth?.reason || PROTECTED_FEATURE_BLOCKED_REASON;
      caseLabel = 'Case 5 — Login failed';
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    seedUrl: input.discovery.seedUrl,
    lifecycle: AUTHENTICATION_LIFECYCLE,
    caseId,
    caseLabel,
    authenticationRequired,
    credentialsSource: input.credentialsSource,
    loginAttempted,
    loginSucceeded,
    verificationStatus,
    protectedTesting: {
      status: protectedStatus,
      reason: protectedReason,
    },
    publicTestingContinues: true,
    reauthenticateOnExpire: authConfig.enabled && config.auth?.reauthenticateOnExpire !== false,
    authReason: auth?.reason ?? null,
    manualAuthenticationRequired,
    manualGateKind: manualGateKind ?? null,
  };
}

export function writeAuthenticationOrchestration(record: AuthenticationOrchestrationRecord): void {
  fs.mkdirSync(PATHS.reports.discovery, { recursive: true });
  writeJson(PATHS.authenticationOrchestrationFile, sanitizeOrchestrationForPersistence(record));
}

export function readAuthenticationOrchestration(): AuthenticationOrchestrationRecord | null {
  return readJsonIfExists<AuthenticationOrchestrationRecord>(PATHS.authenticationOrchestrationFile);
}

/** Propagate orchestration outcomes to child-stage env (no secret values). */
export function applyAuthenticationOrchestrationToEnv(
  record: AuthenticationOrchestrationRecord,
  env: NodeJS.ProcessEnv
): void {
  env.QA_AUTH_ORCHESTRATION_CASE = record.caseId;
  env.QA_AUTH_PROTECTED_STATUS = record.protectedTesting.status;
  env.QA_AUTH_PROTECTED_REASON = record.protectedTesting.reason;
  env.QA_AUTH_PUBLIC_CONTINUES = 'true';
  env.QA_AUTH_REAUTH_ON_EXPIRE = record.reauthenticateOnExpire ? 'true' : 'false';

  if (record.loginSucceeded && record.protectedTesting.status === 'ENABLED') {
    env.QA_AUTH_USE_SESSION = '1';
  } else {
    delete env.QA_AUTH_USE_SESSION;
  }

  if (record.protectedTesting.status === 'BLOCKED' || record.protectedTesting.status === 'MANUAL_ACTION_REQUIRED') {
    env.QA_AUTH_PROTECTED_BLOCKED = '1';
  } else {
    delete env.QA_AUTH_PROTECTED_BLOCKED;
  }
  if (record.manualAuthenticationRequired) {
    env.QA_AUTH_MANUAL_REQUIRED = '1';
    env.QA_AUTH_MANUAL_GATE = record.manualGateKind ?? 'UNKNOWN';
  } else {
    delete env.QA_AUTH_MANUAL_REQUIRED;
    delete env.QA_AUTH_MANUAL_GATE;
  }
}

export function formatAuthenticationOrchestrationBanner(record: AuthenticationOrchestrationRecord): string {
  return [
    `Authentication orchestration: ${record.caseLabel}`,
    `Protected testing: ${record.protectedTesting.status} — ${record.protectedTesting.reason}`,
    'Public testing continues.',
  ].join('\n');
}
