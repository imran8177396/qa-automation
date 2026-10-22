import type { Page } from '@playwright/test';
import type { LoginFailurePattern } from './login-failure-patterns';
import type {
  AuthenticationVerificationRecord,
  AuthenticationVerificationStatus,
  AuthSuccessIndicatorConfig,
} from './verification-types';
import { runAuthenticationVerification } from './verification-engine';

export interface LoginVerificationInput {
  loginPageUrl: string;
  failurePatterns: LoginFailurePattern[];
  successIndicator?: AuthSuccessIndicatorConfig;
  protectedPageUrl?: string;
  executionId?: string;
}

export interface LoginVerificationResult {
  authenticated: boolean;
  reason: string;
  afterUrl: string;
  verificationStatus: AuthenticationVerificationStatus;
  record: AuthenticationVerificationRecord;
}

export async function verifyAuthenticationAfterLogin(
  page: Page,
  input: LoginVerificationInput
): Promise<LoginVerificationResult> {
  const outcome = await runAuthenticationVerification(page, {
    loginPageUrl: input.loginPageUrl,
    failurePatterns: input.failurePatterns,
    successIndicator: input.successIndicator,
    protectedPageUrl: input.protectedPageUrl,
    executionId: input.executionId,
  });

  return {
    authenticated: outcome.status === 'AUTHENTICATED',
    reason: outcome.reason,
    afterUrl: outcome.record.finalUrl,
    verificationStatus: outcome.status,
    record: outcome.record,
  };
}
