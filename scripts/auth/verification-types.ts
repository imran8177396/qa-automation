/**
 * Authentication verification outcomes — distinct from legacy AuthSessionStatus.
 * Evidence records are safe to serialize (no secrets, tokens, or cookie values).
 */

export const AUTHENTICATION_VERIFICATION_STATUSES = [
  'NOT_REQUIRED',
  'DETECTED',
  'AUTHENTICATING',
  'AUTHENTICATED',
  'FAILED',
  'BLOCKED',
  'EXPIRED',
  'INVALID_SESSION',
  'UNKNOWN',
] as const;

export type AuthenticationVerificationStatus = (typeof AUTHENTICATION_VERIFICATION_STATUSES)[number];

/** When auth fails, protected application checks use BLOCKED — not FAIL. */
export const PROTECTED_FEATURE_BLOCKED_REASON = 'Authentication could not be established.';

export interface AuthSuccessIndicatorConfig {
  /** CSS selector expected visible after successful login. */
  selector?: string;
  /** Case-insensitive regex matched against page URL after login. */
  urlPattern?: string;
  /** Case-insensitive regex matched against visible page text (snippet only in logic, not stored). */
  textPattern?: string;
}

export interface AuthenticationVerificationRecord {
  loginUrl: string;
  finalUrl: string;
  status: AuthenticationVerificationStatus;
  successIndicators: string[];
  failureIndicators: string[];
  timestamp: string;
  executionId: string;
  reason: string;
  /** Cookie names only — never values. */
  sessionCookieNames?: string[];
}
