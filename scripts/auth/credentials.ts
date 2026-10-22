import { getCredentials } from '../../utils/env';
import { AUTH_CREDENTIAL_ENV } from './config';
import type { AuthCredentials, CredentialAvailability } from './types';

/**
 * Credential provider abstraction. The env provider is the only source in this phase and
 * delegates to utils/env getCredentials() — the single env entry point stays utils/env.
 * Interactive prompting is intentionally not implemented (CI/headless first).
 *
 * Implementations must never log, persist, or serialize credential values.
 */
export interface CredentialProvider {
  /** Presence metadata only — env var names and booleans, safe for logs/reports. */
  availability(): CredentialAvailability;
  /** In-memory credentials, or null when unset. Never log the returned values. */
  credentials(): AuthCredentials | null;
}

export function envCredentialProvider(): CredentialProvider {
  const read = (): { username: string; password: string } => {
    const { username, password } = getCredentials();
    return { username: username.trim(), password: password.trim() };
  };

  return {
    availability(): CredentialAvailability {
      const { username, password } = read();
      return {
        available: Boolean(username && password),
        source: username || password ? 'env' : 'none',
        usernameEnv: AUTH_CREDENTIAL_ENV.username,
        passwordEnv: AUTH_CREDENTIAL_ENV.password,
        usernamePresent: Boolean(username),
        passwordPresent: Boolean(password),
      };
    },
    credentials(): AuthCredentials | null {
      const { username, password } = read();
      if (!username || !password) return null;
      return { username, password };
    },
  };
}
