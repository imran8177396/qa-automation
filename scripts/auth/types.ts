/**
 * Authentication Engine — canonical state model.
 *
 * Architecture step (Step 1): types only. No login automation lives here.
 * This module is intentionally dependency-free (no scripts/types.ts import)
 * so scripts/types.ts can reference AuthConfigSection without an import cycle.
 *
 * Security contract for every module in scripts/auth/:
 * - Credentials are env-only (QA_USERNAME / QA_PASSWORD) and never read from qa.config.json.
 * - Passwords/tokens are never logged, persisted, or serialized into reportable snapshots.
 * - No fake results: unimplemented or unrunnable steps report BLOCKED / NOT_ATTEMPTED
 *   with an explicit reason — never a synthesized success.
 */

import type { AuthenticationVerificationRecord } from './verification-types';

/** Website classification — does the site present an authentication surface? */
export const AUTH_SITE_KINDS = ['public', 'authenticated', 'unknown'] as const;
export type AuthSiteKind = (typeof AUTH_SITE_KINDS)[number];

/**
 * Session / attempt lifecycle statuses.
 * Covers: authentication required, successful, failed, blocked, session expired,
 * session invalid, logout, and not-attempted (public sites / no attempt made).
 */
export const AUTH_SESSION_STATUSES = [
  'NOT_ATTEMPTED',
  'AUTHENTICATION_REQUIRED',
  'AUTHENTICATION_SUCCESSFUL',
  'AUTHENTICATION_FAILED',
  'AUTHENTICATION_BLOCKED',
  'SESSION_EXPIRED',
  'SESSION_INVALID',
  'LOGGED_OUT',
] as const;
export type AuthSessionStatus = (typeof AUTH_SESSION_STATUSES)[number];

/**
 * Validity of a stored Playwright storageState artifact.
 * 'valid' means structurally sound and not expired by cookie-expiry inspection —
 * it is NOT proof of an authenticated server-side session.
 */
export type StoredSessionValidity = 'valid' | 'expired' | 'invalid' | 'absent';

/** In-memory credentials. Never log, persist, or serialize. */
export interface AuthCredentials {
  username: string;
  password: string;
}

/** Credential presence metadata — env var NAMES and presence booleans only, never values. */
export interface CredentialAvailability {
  available: boolean;
  source: 'env' | 'none';
  usernameEnv: string;
  passwordEnv: string;
  usernamePresent: boolean;
  passwordPresent: boolean;
}

/**
 * Optional non-secret `auth` section for qa.config.json.
 * Credentials are env-only and must never be added here.
 */
export interface AuthConfigSection {
  /** Default true. False disables the engine; discovery/public-site flow is unchanged. */
  enabled?: boolean;
  /** Session artifact profile name → playwright/.auth/<profile>.json. Default 'default'. */
  sessionProfile?: string;
  /** Optional regex strings (case-insensitive) extending login-failure detection after submit. */
  loginFailurePatterns?: string[];
  /** Optional post-login success indicator (selector / URL / visible text pattern). */
  successIndicator?: {
    selector?: string;
    urlPattern?: string;
    textPattern?: string;
  };
  /** When true (default), expired sessions attempt safe re-login during long runs. */
  reauthenticateOnExpire?: boolean;
}

/** Read-only observation of a page's authentication surface. */
export interface AuthSiteDetection {
  siteKind: AuthSiteKind;
  loginFormObserved: boolean;
  gatedMessage: string | null;
  pageUrl: string;
  reason: string;
}

/** Stored-session artifact metadata. Never contains cookies/tokens themselves. */
export interface StoredSessionInfo {
  artifactPath: string | null;
  validity: StoredSessionValidity;
  reason: string;
}

/**
 * Reportable snapshot of an engine operation. Safe to serialize:
 * carries status/reason/paths only — never session material or credential values.
 */
export interface AuthSessionSnapshot {
  status: AuthSessionStatus;
  siteKind: AuthSiteKind;
  reason: string;
  session: StoredSessionInfo;
  attemptedAt: string | null;
  loginPageUrl?: string;
  verification?: AuthenticationVerificationRecord;
}
