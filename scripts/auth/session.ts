import fs from 'fs';
import path from 'path';
import type { BrowserContext } from '@playwright/test';
import { readJsonIfExists, writeJson } from '../discovery/write-json';
import { sanitizeSessionProfile } from './config';
import type { StoredSessionInfo, StoredSessionValidity } from './types';

/** Playwright storageState as produced by BrowserContext.storageState(). */
export type StorageState = Awaited<ReturnType<BrowserContext['storageState']>>;

interface StorageStateCookieShape {
  name?: unknown;
  value?: unknown;
  expires?: unknown;
}

function isStorageStateShape(value: unknown): value is StorageState {
  if (value === null || typeof value !== 'object') return false;
  const candidate = value as { cookies?: unknown; origins?: unknown };
  return Array.isArray(candidate.cookies) && Array.isArray(candidate.origins);
}

export function sessionArtifactPath(sessionDir: string, profile: string): string {
  return path.join(sessionDir, `${sanitizeSessionProfile(profile)}.json`);
}

/**
 * Pure validity inspection of a stored storageState. 'valid' means structurally sound with
 * no expired cookies — cookie-expiry inspection only, never proof of a live server session.
 * Session cookies (expires = -1) cannot be expiry-verified and are treated as unexpired.
 */
export function classifyStoredSession(
  state: unknown,
  nowMs: number = Date.now()
): { validity: Exclude<StoredSessionValidity, 'absent'>; reason: string } {
  if (!isStorageStateShape(state)) {
    return { validity: 'invalid', reason: 'Artifact is not a Playwright storageState (cookies/origins shape missing)' };
  }
  const cookies = state.cookies as StorageStateCookieShape[];
  const origins = state.origins as unknown[];
  if (cookies.length === 0 && origins.length === 0) {
    return { validity: 'invalid', reason: 'storageState holds no cookies or origin storage — not an authenticated session' };
  }
  const nowSeconds = Math.floor(nowMs / 1000);
  let expiring = 0;
  let expired = 0;
  for (const cookie of cookies) {
    if (typeof cookie.expires === 'number' && cookie.expires > 0) {
      expiring += 1;
      if (cookie.expires <= nowSeconds) expired += 1;
    }
  }
  if (expiring > 0 && expired === expiring) {
    return { validity: 'expired', reason: `All ${expiring} expiry-bearing cookie(s) are in the past` };
  }
  const sessionCookies = cookies.length - expiring;
  return {
    validity: 'valid',
    reason:
      `${cookies.length} cookie(s), ${origins.length} origin(s); ` +
      `${sessionCookies} session cookie(s) cannot be expiry-verified` +
      (expired > 0 ? `; ${expired} expired cookie(s) ignored` : ''),
  };
}

/** Reads a stored session artifact. Missing file → validity 'absent'. Never throws on bad JSON. */
export function loadStoredSession(artifactPath: string): { state: StorageState | null; info: StoredSessionInfo } {
  if (!fs.existsSync(artifactPath)) {
    return {
      state: null,
      info: { artifactPath, validity: 'absent', reason: 'No stored session artifact for this profile' },
    };
  }
  const raw = readJsonIfExists<unknown>(artifactPath);
  const { validity, reason } = classifyStoredSession(raw);
  return {
    state: validity === 'invalid' ? null : (raw as StorageState),
    info: { artifactPath, validity, reason },
  };
}

/**
 * Persists session material under playwright/.auth (gitignored, qa:clean allowlisted).
 * Contains cookies/tokens — never commit, never copy into reports/.
 */
export function persistStoredSession(artifactPath: string, state: StorageState): void {
  writeJson(artifactPath, state);
}

export function clearStoredSession(artifactPath: string): boolean {
  if (!fs.existsSync(artifactPath)) return false;
  fs.unlinkSync(artifactPath);
  return true;
}

/** BrowserContext integration point — pass to browser.newContext(...) / context options. */
export function contextOptionsWithSession(state: StorageState): { storageState: StorageState } {
  return { storageState: state };
}
