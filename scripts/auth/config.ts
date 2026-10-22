import path from 'path';
import { ROOT } from '../lib/paths';
import { getEnv } from '../../utils/env';
import { compileLoginFailurePatterns, type LoginFailurePattern } from './login-failure-patterns';
import type { AuthConfigSection } from './types';
import type { AuthSuccessIndicatorConfig } from './verification-types';

/** Env var NAMES for UI credentials. Values are read only via utils/env getCredentials(). */
export const AUTH_CREDENTIAL_ENV = { username: 'QA_USERNAME', password: 'QA_PASSWORD' } as const;

/** Optional env var holding a full login page URL. Never a credential. */
export const AUTH_LOGIN_URL_ENV = 'QA_LOGIN_URL';

export const DEFAULT_SESSION_PROFILE = 'default';

/**
 * Session artifacts live under playwright/.auth — already gitignored and already on the
 * qa:clean allowlist (scripts/lib/clean-test-data.ts), so current-run sessions are wiped
 * between runs and must always be reproducible from env credentials.
 */
export interface AuthConfig {
  enabled: boolean;
  /** Resolved login URL (env QA_LOGIN_URL, then optional urls.login fallback). Null when unset. */
  loginUrl: string | null;
  sessionProfile: string;
  sessionDir: string;
  credentialEnvNames: { username: string; password: string };
  loginFailurePatterns: LoginFailurePattern[];
  successIndicator?: AuthSuccessIndicatorConfig;
}

/** Profile names become file names — restrict to a safe charset (no path traversal). */
export function sanitizeSessionProfile(raw: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_-]/g, '-').replace(/-{2,}/g, '-');
  return cleaned.replace(/^-+|-+$/g, '') || DEFAULT_SESSION_PROFILE;
}

export function resolveAuthConfig(section?: AuthConfigSection, fallbackLoginUrl?: string): AuthConfig {
  const envLoginUrl = getEnv(AUTH_LOGIN_URL_ENV).trim();
  const configLoginUrl = (fallbackLoginUrl ?? '').trim();
  return {
    enabled: section?.enabled ?? true,
    loginUrl: envLoginUrl || configLoginUrl || null,
    sessionProfile: sanitizeSessionProfile(section?.sessionProfile ?? DEFAULT_SESSION_PROFILE),
    sessionDir: path.join(ROOT, 'playwright', '.auth'),
    credentialEnvNames: { ...AUTH_CREDENTIAL_ENV },
    loginFailurePatterns: compileLoginFailurePatterns(section?.loginFailurePatterns),
    successIndicator: section?.successIndicator,
  };
}
