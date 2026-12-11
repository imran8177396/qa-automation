import type { AuthCredentials } from './types';
import { canPromptInteractively, promptForCredentials } from './interactive-prompt';

export type CredentialSource = 'env' | 'interactive' | 'none';

export const CREDENTIALS_UNAVAILABLE_REASON = 'Authentication credentials were not supplied.';

export function credentialsFromEnv(env: NodeJS.ProcessEnv = process.env): AuthCredentials | null {
  const user = (env.QA_USERNAME ?? '').trim();
  const pass = (env.QA_PASSWORD ?? '').trim();
  if (!user || !pass) return null;
  return { username: user, password: pass };
}

/** Apply resolved credentials to the process env for child stages (values never logged). */
export function applyCredentialsToEnv(credentials: AuthCredentials, env: NodeJS.ProcessEnv): void {
  env.QA_USERNAME = credentials.username;
  env.QA_PASSWORD = credentials.password;
}

/**
 * Env first, then optional interactive prompt when authentication is required.
 * CI and non-TTY runs never prompt.
 */
export async function resolveCredentialsForAuthentication(input: {
  authenticationRequired: boolean;
  env?: NodeJS.ProcessEnv;
  allowInteractive?: boolean;
}): Promise<{ credentials: AuthCredentials | null; source: CredentialSource }> {
  const env = input.env ?? process.env;
  const fromEnv = credentialsFromEnv(env);
  if (fromEnv) return { credentials: fromEnv, source: 'env' };

  if (!input.authenticationRequired) {
    return { credentials: null, source: 'none' };
  }

  const allowInteractive = input.allowInteractive ?? true;
  if (!allowInteractive || !canPromptInteractively(env)) {
    return { credentials: null, source: 'none' };
  }

  const prompted = await promptForCredentials();
  if (!prompted) return { credentials: null, source: 'none' };
  applyCredentialsToEnv(prompted, env);
  return { credentials: prompted, source: 'interactive' };
}
