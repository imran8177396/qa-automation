import type { PlaywrightTestConfig } from '@playwright/test';
import { resolveAuthConfig } from '../auth/config';
import { resolveBoundStorageStatePath } from '../auth/session-binding';

/**
 * Optional Playwright `use.storageState` when QA_AUTH_USE_SESSION is enabled and a session
 * is bound to the same origin as baseURL. Never attaches cross-site session material.
 */
export function playwrightSessionUseOptions(
  baseURL: string
): Pick<NonNullable<PlaywrightTestConfig['use']>, 'storageState'> {
  const enabled =
    process.env.QA_AUTH_USE_SESSION === '1' || process.env.QA_AUTH_USE_SESSION === 'true';
  if (!enabled || !baseURL.trim()) return {};

  const config = resolveAuthConfig();
  const storagePath = resolveBoundStorageStatePath({
    baseURL,
    sessionDir: config.sessionDir,
    sessionProfile: config.sessionProfile,
  });
  if (!storagePath) return {};
  return { storageState: storagePath };
}
