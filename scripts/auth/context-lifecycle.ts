import type { Browser, BrowserContext, Page } from '@playwright/test';
import { REAL_DEVICE_EMULATION_DISCLAIMER } from '../core/safety-policy';
import { createAuthEngine, type AuthEngine } from './engine';
import { executeLogin } from './login-handler';
import { resolveAuthConfig } from './config';
import { loadStoredSession, type StorageState } from './session';
import {
  persistSessionWithBinding,
  readSessionBinding,
  resolveBoundStorageStatePath,
  targetOrigin,
} from './session-binding';
import { verificationStatusFromStoredSession } from './verification-engine';
import { runAuthenticationVerification } from './verification-engine';
import { envCredentialProvider } from './credentials';
import type { AuthCredentials } from './types';

export type AuthContextPhase =
  | 'CREATE'
  | 'USE'
  | 'VALIDATE'
  | 'EXPIRE'
  | 'REAUTHENTICATE'
  | 'CLOSE';

export interface AuthContextLifecycleOptions {
  baseURL: string;
  sessionDir?: string;
  sessionProfile?: string;
  loginPath?: string;
  authEngine?: AuthEngine;
  credentials?: AuthCredentials | null;
}

export interface OpenAuthenticatedContextResult {
  context: BrowserContext | null;
  phase: AuthContextPhase;
  reason: string;
  storageStatePath?: string;
  disclaimer: string;
}

function defaultSessionDir(): string {
  return resolveAuthConfig().sessionDir;
}

export function createAuthContextLifecycle(options: AuthContextLifecycleOptions) {
  const config = resolveAuthConfig();
  const sessionDir = options.sessionDir ?? config.sessionDir;
  const sessionProfile = options.sessionProfile ?? config.sessionProfile;
  const engine = options.authEngine ?? createAuthEngine();
  const origin = targetOrigin(options.baseURL);

  const validateStoredSession = (): { ok: boolean; phase: AuthContextPhase; path?: string; reason: string } => {
    if (!origin) {
      return { ok: false, phase: 'VALIDATE', reason: 'baseURL origin could not be determined' };
    }
    const path = resolveBoundStorageStatePath({
      baseURL: options.baseURL,
      sessionDir,
      sessionProfile,
    });
    if (!path) {
      return { ok: false, phase: 'EXPIRE', reason: 'No valid session bound to this origin' };
    }
    const loaded = loadStoredSession(path);
    const status = verificationStatusFromStoredSession(loaded.info.validity);
    if (status === 'EXPIRED') {
      return { ok: false, phase: 'EXPIRE', reason: loaded.info.reason, path };
    }
    if (status === 'INVALID_SESSION') {
      return { ok: false, phase: 'EXPIRE', reason: loaded.info.reason, path };
    }
    if (!loaded.state) {
      return { ok: false, phase: 'EXPIRE', reason: 'Stored session artifact is missing' };
    }
    return { ok: true, phase: 'VALIDATE', path, reason: 'Stored session is bound to this origin and structurally valid' };
  };

  const createViaLogin = async (browser: Browser): Promise<OpenAuthenticatedContextResult> => {
    if (!origin) {
      return {
        context: null,
        phase: 'CREATE',
        reason: 'Cannot create authenticated context without a target origin',
        disclaimer: REAL_DEVICE_EMULATION_DISCLAIMER,
      };
    }
    const creds =
      options.credentials ??
      (engine.credentialAvailability().available ? envCredentialProvider().credentials() : null);
    if (!creds) {
      return {
        context: null,
        phase: 'CREATE',
        reason: 'Valid authentication credentials were not supplied',
        disclaimer: REAL_DEVICE_EMULATION_DISCLAIMER,
      };
    }

    const bootstrap = await browser.newContext({ baseURL: options.baseURL });
    const page = await bootstrap.newPage();
    const loginUrl = config.loginUrl ?? `${options.baseURL.replace(/\/+$/, '')}${options.loginPath ?? '/login.html'}`;
    try {
      await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 35000 });
    } catch (error) {
      await bootstrap.close();
      return {
        context: null,
        phase: 'CREATE',
        reason: `Could not open login surface: ${error instanceof Error ? error.message : String(error)}`,
        disclaimer: REAL_DEVICE_EMULATION_DISCLAIMER,
      };
    }

    const login = await executeLogin(page, creds, {
      failurePatterns: config.loginFailurePatterns,
      successIndicator: config.successIndicator,
    });
    if (login.status !== 'AUTHENTICATION_SUCCESSFUL') {
      await bootstrap.close();
      return {
        context: null,
        phase: 'CREATE',
        reason: login.reason,
        disclaimer: REAL_DEVICE_EMULATION_DISCLAIMER,
      };
    }

    const state = await bootstrap.storageState();
    persistSessionWithBinding(sessionDir, sessionProfile, state, origin);
    await bootstrap.close();

    const context = await browser.newContext({ baseURL: options.baseURL, storageState: state });
    return {
      context,
      phase: 'CREATE',
      reason: 'Authenticated BrowserContext created after observed login',
      storageStatePath: resolveBoundStorageStatePath({ baseURL: options.baseURL, sessionDir, sessionProfile }) ?? undefined,
      disclaimer: REAL_DEVICE_EMULATION_DISCLAIMER,
    };
  };

  return {
    validateStoredSession,
    async openAuthenticatedContext(browser: Browser): Promise<OpenAuthenticatedContextResult> {
      const validated = validateStoredSession();
      if (validated.ok && validated.path) {
        const loaded = loadStoredSession(validated.path);
        const context = await browser.newContext({
          baseURL: options.baseURL,
          storageState: loaded.state as StorageState,
        });
        return {
          context,
          phase: 'USE',
          reason: validated.reason,
          storageStatePath: validated.path,
          disclaimer: REAL_DEVICE_EMULATION_DISCLAIMER,
        };
      }

      const rebound = readSessionBinding(sessionDir);
      if (rebound && origin && rebound.origin !== origin) {
        return {
          context: null,
          phase: 'CREATE',
          reason: 'Stored session belongs to a different origin — cross-site reuse is blocked',
          disclaimer: REAL_DEVICE_EMULATION_DISCLAIMER,
        };
      }

      const created = await createViaLogin(browser);
      if (created.context) return created;

      return {
        context: null,
        phase: 'REAUTHENTICATE',
        reason: created.reason,
        disclaimer: REAL_DEVICE_EMULATION_DISCLAIMER,
      };
    },

    async validateLiveSession(page: Page, loginPageUrl: string): Promise<boolean> {
      const outcome = await runAuthenticationVerification(page, {
        loginPageUrl,
        failurePatterns: config.loginFailurePatterns,
        successIndicator: config.successIndicator,
      });
      return outcome.status === 'AUTHENTICATED';
    },

    async close(context: BrowserContext): Promise<void> {
      await context.close();
    },
  };
}
