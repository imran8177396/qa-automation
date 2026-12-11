import { redactSecrets } from '../core/safety-policy';
import type { AuthAttempt } from '../discovery/auth-session';
import type { DiscoveryResult } from '../discovery/types';
import type { AuthenticationOrchestrationRecord } from '../orchestrator/authentication-integration';

export function sanitizeAuthAttemptForPersistence(auth?: AuthAttempt): AuthAttempt | undefined {
  if (!auth) return auth;
  return {
    ...auth,
    reason: redactSecrets(auth.reason) as string,
    loginPageUrl: auth.loginPageUrl ? (redactSecrets(auth.loginPageUrl) as string) : auth.loginPageUrl,
    afterUrl: auth.afterUrl ? (redactSecrets(auth.afterUrl) as string) : auth.afterUrl,
  };
}

export function sanitizeDiscoveryForPersistence(discovery: DiscoveryResult): DiscoveryResult {
  return {
    ...discovery,
    auth: sanitizeAuthAttemptForPersistence(discovery.auth),
  };
}

export function sanitizeOrchestrationForPersistence(
  record: AuthenticationOrchestrationRecord
): AuthenticationOrchestrationRecord {
  return {
    ...record,
    authReason: record.authReason ? (redactSecrets(record.authReason) as string) : record.authReason,
    protectedTesting: {
      ...record.protectedTesting,
      reason: redactSecrets(record.protectedTesting.reason) as string,
    },
  };
}
