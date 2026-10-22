import type { LoginFailureCategory } from './login-failure-patterns';
import type { ManualAuthenticationGateKind } from './manual-authentication-gate';
import type { AuthenticationVerificationRecord } from './verification-types';

export type LoginExecutionStatus =
  | 'AUTHENTICATION_SUCCESSFUL'
  | 'AUTHENTICATION_FAILED'
  | 'AUTHENTICATION_BLOCKED'
  | 'UNKNOWN';

/** Locator strategies only — never field values. */
export interface LoginExecutionEvidence {
  usernameFieldLocator: string;
  passwordFieldLocator: string;
  submitControlLocator: string;
}

/** Report-safe login outcome. Never includes credentials or password values. */
export interface LoginExecutionResult {
  status: LoginExecutionStatus;
  attempted: boolean;
  reason: string;
  loginPageUrl?: string;
  afterUrl?: string;
  failureCategory?: LoginFailureCategory;
  evidence?: LoginExecutionEvidence;
  verification?: AuthenticationVerificationRecord;
  manualAuthenticationRequired?: boolean;
  manualGateKind?: ManualAuthenticationGateKind;
}

export function loginResultToAuthAttempt(result: LoginExecutionResult): {
  attempted: boolean;
  succeeded: boolean;
  reason: string;
  loginPageUrl?: string;
  afterUrl?: string;
  manualAuthenticationRequired?: boolean;
  manualGateKind?: ManualAuthenticationGateKind;
} {
  return {
    attempted: result.attempted,
    succeeded: result.status === 'AUTHENTICATION_SUCCESSFUL',
    reason: result.reason,
    loginPageUrl: result.loginPageUrl,
    afterUrl: result.afterUrl,
    manualAuthenticationRequired: result.manualAuthenticationRequired,
    manualGateKind: result.manualGateKind,
  };
}
