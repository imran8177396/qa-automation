import type { Page } from '@playwright/test';
import type { LoginFailurePattern } from './login-failure-patterns';
import type { StoredSessionValidity } from './types';
import {
  collectVerificationSignals,
  sessionCookieNamesOnly,
  type CollectedVerificationSignals,
} from './verification-signals';
import type {
  AuthSuccessIndicatorConfig,
  AuthenticationVerificationRecord,
  AuthenticationVerificationStatus,
} from './verification-types';
import { PROTECTED_FEATURE_BLOCKED_REASON } from './verification-types';

export function executionIdFromEnv(): string {
  return process.env.QA_EXECUTION_ID?.trim() || `auth-${new Date().toISOString()}`;
}

/**
 * Evidence-based status decision. Does not require all success signals.
 * Never returns AUTHENTICATED without at least one success indicator and zero failure indicators.
 */
export function decideAuthenticationVerification(
  signals: CollectedVerificationSignals
): { status: AuthenticationVerificationStatus; reason: string } {
  if (signals.failure.length > 0) {
    return {
      status: 'FAILED',
      reason: `Login verification failed (${signals.failure.join(', ')})`,
    };
  }
  if (signals.success.length > 0) {
    return {
      status: 'AUTHENTICATED',
      reason: `Authentication verified (${signals.success.join(', ')})`,
    };
  }
  return {
    status: 'UNKNOWN',
    reason: 'Authentication outcome could not be verified from observed signals',
  };
}

export interface RunAuthenticationVerificationInput {
  loginPageUrl: string;
  failurePatterns: LoginFailurePattern[];
  successIndicator?: AuthSuccessIndicatorConfig;
  protectedPageUrl?: string;
  executionId?: string;
  timestamp?: string;
}

export interface AuthenticationVerificationOutcome {
  status: AuthenticationVerificationStatus;
  reason: string;
  record: AuthenticationVerificationRecord;
}

export async function runAuthenticationVerification(
  page: Page,
  input: RunAuthenticationVerificationInput
): Promise<AuthenticationVerificationOutcome> {
  const signals = await collectVerificationSignals(page, {
    loginPageUrl: input.loginPageUrl,
    failurePatterns: input.failurePatterns,
    successIndicator: input.successIndicator,
    protectedPageUrl: input.protectedPageUrl,
  });

  const { status, reason } = decideAuthenticationVerification(signals);
  const cookieNames = await sessionCookieNamesOnly(page.context());

  const record: AuthenticationVerificationRecord = {
    loginUrl: input.loginPageUrl,
    finalUrl: page.url(),
    status,
    successIndicators: signals.success,
    failureIndicators: signals.failure,
    timestamp: input.timestamp ?? new Date().toISOString(),
    executionId: input.executionId ?? executionIdFromEnv(),
    reason,
    sessionCookieNames: cookieNames.length ? cookieNames : undefined,
  };

  return { status, reason, record };
}

/** Map stored session artifact validity to verification status (no live page). */
export function verificationStatusFromStoredSession(validity: StoredSessionValidity): AuthenticationVerificationStatus {
  if (validity === 'valid') return 'AUTHENTICATED';
  if (validity === 'expired') return 'EXPIRED';
  if (validity === 'invalid') return 'INVALID_SESSION';
  return 'UNKNOWN';
}

/** Protected UI/API checks must not FAIL when auth failed — they are BLOCKED. */
export function protectedFeatureOutcome(authStatus: AuthenticationVerificationStatus): {
  blocked: boolean;
  reason?: string;
} {
  if (authStatus === 'AUTHENTICATED' || authStatus === 'NOT_REQUIRED') {
    return { blocked: false };
  }
  return { blocked: true, reason: PROTECTED_FEATURE_BLOCKED_REASON };
}
