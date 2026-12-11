import type { Page } from '@playwright/test';
import { resolveAuthConfig, type AuthConfig } from './config';
import { envCredentialProvider, type CredentialProvider } from './credentials';
import { detectSiteAuth } from './detector';
import { executeLogin } from './login-handler';
import { targetOrigin, persistSessionWithBinding } from './session-binding';
import { loadStoredSession, sessionArtifactPath } from './session';
import type {
  AuthConfigSection,
  AuthSessionSnapshot,
  AuthSessionStatus,
  AuthSiteDetection,
  AuthSiteKind,
  CredentialAvailability,
  StoredSessionInfo,
} from './types';

export interface AuthEngineOptions {
  /** qa.config.json `auth` section (non-secret). */
  section?: AuthConfigSection;
  /** Optional urls.login fallback when QA_LOGIN_URL is unset. */
  fallbackLoginUrl?: string;
  /** Override for tests; defaults to the env provider. */
  credentials?: CredentialProvider;
  /** Pre-resolved config override for tests; wins over section/fallbackLoginUrl. */
  config?: AuthConfig;
}

/**
 * Authentication Engine facade — single entry point for discovery, Playwright fixtures,
 * and (later) orchestrator/reporting integration.
 *
 * Architecture step scope: site detection, credential availability, and stored-session
 * inspection are real. Login automation is NOT implemented yet — establishSession()
 * returns an honest AUTHENTICATION_BLOCKED snapshot instead of a fake success. The login
 * step will delegate to the existing scripts/discovery/auth-session.ts tryDiscoveryLogin
 * (observed-form strategy) rather than a second login implementation.
 */
export interface AuthEngine {
  readonly config: AuthConfig;
  /** Read-only classification of the current page's authentication surface. */
  detectSite(page: Page): Promise<AuthSiteDetection>;
  /** Credential presence metadata (env var names + booleans only). */
  credentialAvailability(): CredentialAvailability;
  /** Stored-session artifact metadata for the configured profile. */
  storedSession(): StoredSessionInfo;
  /** Perform observed-form login on the given page and persist storageState when successful. */
  establishSession(page: Page): Promise<AuthSessionSnapshot>;
  /** Clears engine-held session state. No browser logout is performed in this step. */
  endSession(): Promise<AuthSessionSnapshot>;
}

export function createAuthEngine(options: AuthEngineOptions = {}): AuthEngine {
  const config = options.config ?? resolveAuthConfig(options.section, options.fallbackLoginUrl);
  const credentials = options.credentials ?? envCredentialProvider();
  const artifactPath = sessionArtifactPath(config.sessionDir, config.sessionProfile);

  const storedInfo = (): StoredSessionInfo => loadStoredSession(artifactPath).info;

  const snapshot = (
    status: AuthSessionStatus,
    reason: string,
    siteKind: AuthSiteKind = 'unknown',
    attemptedAt: string | null = null
  ): AuthSessionSnapshot => ({ status, siteKind, reason, session: storedInfo(), attemptedAt });

  return {
    config,

    detectSite(page: Page): Promise<AuthSiteDetection> {
      return detectSiteAuth(page, { authenticatedSession: storedInfo().validity === 'valid' });
    },

    credentialAvailability(): CredentialAvailability {
      return credentials.availability();
    },

    storedSession(): StoredSessionInfo {
      return storedInfo();
    },

    async establishSession(page: Page): Promise<AuthSessionSnapshot> {
      const attemptedAt = new Date().toISOString();
      if (!config.enabled) {
        return snapshot(
          'AUTHENTICATION_BLOCKED',
          'Authentication engine is disabled (qa.config.json auth.enabled = false)',
          'unknown',
          attemptedAt
        );
      }
      const availability = credentials.availability();
      if (!availability.available) {
        const missing = [
          availability.usernamePresent ? null : availability.usernameEnv,
          availability.passwordPresent ? null : availability.passwordEnv,
        ]
          .filter((name): name is string => Boolean(name))
          .join(' and ');
        return snapshot(
          'AUTHENTICATION_BLOCKED',
          `${missing || 'Credentials'} not set — auth-dependent checks stay REQUIRES_CONFIGURATION`,
          'unknown',
          attemptedAt
        );
      }
      const creds = credentials.credentials();
      if (!creds) {
        return snapshot(
          'AUTHENTICATION_BLOCKED',
          'Valid authentication credentials were not supplied',
          'unknown',
          attemptedAt
        );
      }

      const login = await executeLogin(page, creds, {
        failurePatterns: config.loginFailurePatterns,
        successIndicator: config.successIndicator,
      });
      const siteKind: AuthSiteKind =
        login.status === 'AUTHENTICATION_SUCCESSFUL' ? 'authenticated' : 'unknown';

      if (login.status === 'AUTHENTICATION_SUCCESSFUL') {
        const state = await page.context().storageState();
        const origin = targetOrigin(page.url());
        if (origin) {
          persistSessionWithBinding(config.sessionDir, config.sessionProfile, state, origin);
        }
      }

      const status: AuthSessionStatus =
        login.status === 'AUTHENTICATION_SUCCESSFUL'
          ? 'AUTHENTICATION_SUCCESSFUL'
          : login.status === 'AUTHENTICATION_FAILED'
            ? 'AUTHENTICATION_FAILED'
            : login.status === 'AUTHENTICATION_BLOCKED'
              ? 'AUTHENTICATION_BLOCKED'
              : 'AUTHENTICATION_FAILED';

      return {
        status,
        siteKind,
        reason: login.reason,
        session: storedInfo(),
        attemptedAt,
        loginPageUrl: login.loginPageUrl,
        verification: login.verification,
      };
    },

    async endSession(): Promise<AuthSessionSnapshot> {
      return snapshot(
        'LOGGED_OUT',
        'Engine holds no in-memory session in the architecture step; no browser logout was performed'
      );
    },
  };
}
