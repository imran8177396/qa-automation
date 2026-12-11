import fs from 'fs';
import path from 'path';
import { readJsonIfExists, writeJson } from '../discovery/write-json';
import { originOf } from '../lib/suite-origin';
import { loadStoredSession, sessionArtifactPath } from './session';
import { sanitizeSessionProfile } from './config';

export const SESSION_BINDING_FILENAME = 'binding.json';

export interface SessionBindingRecord {
  /** Canonical site origin — session must not be reused on another origin. */
  origin: string;
  sessionProfile: string;
  /** File name under playwright/.auth (not an absolute path). */
  artifactFile: string;
  updatedAt: string;
}

export function sessionBindingPath(sessionDir: string): string {
  return path.join(sessionDir, SESSION_BINDING_FILENAME);
}

export function writeSessionBinding(sessionDir: string, record: SessionBindingRecord): void {
  fs.mkdirSync(sessionDir, { recursive: true });
  writeJson(sessionBindingPath(sessionDir), record);
}

export function readSessionBinding(sessionDir: string): SessionBindingRecord | null {
  return readJsonIfExists<SessionBindingRecord>(sessionBindingPath(sessionDir));
}

export function targetOrigin(baseURL: string): string | null {
  const origin = originOf(baseURL);
  return origin === 'NOT_AVAILABLE' ? null : origin;
}

/**
 * Returns a bound storageState file path only when the binding origin matches the target.
 * Never reuses session material across websites.
 */
export function resolveBoundStorageStatePath(input: {
  baseURL: string;
  sessionDir: string;
  sessionProfile?: string;
}): string | null {
  const expectedOrigin = targetOrigin(input.baseURL);
  if (!expectedOrigin) return null;

  const binding = readSessionBinding(input.sessionDir);
  if (!binding || binding.origin !== expectedOrigin) return null;

  const profile = sanitizeSessionProfile(input.sessionProfile ?? binding.sessionProfile);
  const artifactPath = path.join(
    input.sessionDir,
    binding.artifactFile || `${profile}.json`
  );
  if (!fs.existsSync(artifactPath)) return null;

  const loaded = loadStoredSession(artifactPath);
  if (!loaded.state) return null;
  if (loaded.info.validity === 'expired' || loaded.info.validity === 'invalid') return null;
  return artifactPath;
}

export function persistSessionWithBinding(
  sessionDir: string,
  profile: string,
  state: import('./session').StorageState,
  origin: string
): string {
  const artifactPath = sessionArtifactPath(sessionDir, profile);
  writeJson(artifactPath, state);
  writeSessionBinding(sessionDir, {
    origin,
    sessionProfile: sanitizeSessionProfile(profile),
    artifactFile: path.basename(artifactPath),
    updatedAt: new Date().toISOString(),
  });
  return artifactPath;
}
