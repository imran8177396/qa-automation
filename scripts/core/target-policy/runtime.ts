import { loadConfig } from '../../lib/load-config';
import { readJsonIfExists } from '../../discovery/write-json';
import { PATHS } from '../../lib/paths';
import { readLastTargetUrl } from '../../lib/last-target';
import type { LastTargetRecord } from '../../lib/last-target';
import { resolveProjectId } from '../platform/project';
import { buildTargetPolicy } from './policy';
import { validateTargetCandidates, type TargetCandidate, type TargetPolicyValidation } from './validate';
import type { TargetPolicy, TargetProfile } from './types';

/** Env switch for CI runs against the local fixture site. Only `fixture` is honoured. */
export const TARGET_PROFILE_ENV = 'QA_TARGET_PROFILE';

/**
 * Active policy profile: `QA_TARGET_PROFILE=fixture` overrides the config profile;
 * any other value is ignored so `demo` or a typo cannot be switched on from the environment.
 * The fixture profile itself only accepts a loopback base URL (see buildTargetPolicy).
 */
export function resolveActiveTargetProfile(
  configProfile: TargetProfile | undefined,
  envValue: string | undefined = process.env[TARGET_PROFILE_ENV]
): TargetProfile | undefined {
  return envValue?.trim().toLowerCase() === 'fixture' ? 'fixture' : configProfile;
}

function readLastTargetRecord(filePath = PATHS.lastTarget): LastTargetRecord | null {
  return readJsonIfExists<LastTargetRecord>(filePath);
}

export function activeTargetCandidates(input?: {
  cliUrl?: string;
  playwrightEnvUrl?: string;
  websiteEnvUrl?: string;
  lastTargetFile?: string;
  discoverySeedUrl?: string | null;
}): TargetCandidate[] {
  const config = loadConfig();
  const active = config.environment?.active ?? 'development';
  const environmentUrl = config.environments?.[active]?.websiteUrl ?? '';
  const last = readLastTargetRecord(input?.lastTargetFile);
  const lastUrl = input?.lastTargetFile ? readLastTargetUrl(input.lastTargetFile) : readLastTargetUrl();
  const candidates: TargetCandidate[] = [];
  const push = (source: TargetCandidate['source'], url: string | null | undefined, projectId?: string | null) => {
    if (url?.trim()) candidates.push({ source, url: url.trim(), projectId });
  };
  push('cli', input?.cliUrl);
  push('playwright-env', input?.playwrightEnvUrl ?? process.env.QA_PLAYWRIGHT_BASE_URL);
  push('website-env', input?.websiteEnvUrl ?? process.env.QA_WEBSITE_URL);
  push('last-target', lastUrl, last?.projectId);
  push('config-environment', environmentUrl);
  push('config-website', config.urls?.website);
  push('discovery-seed', input?.discoverySeedUrl);
  if (config.playwright?.baseURL) push('playwright-base-url', config.playwright.baseURL);
  return candidates;
}

export function validateActiveTargetPolicy(input?: {
  cliUrl?: string;
  playwrightEnvUrl?: string;
  websiteEnvUrl?: string;
  lastTargetFile?: string;
  discoverySeedUrl?: string | null;
}): TargetPolicyValidation {
  const config = loadConfig();
  const projectId = resolveProjectId({
    env: process.env.QA_PROJECT,
    config: config.project,
  });
  return validateTargetCandidates({
    projectId,
    environmentName: config.environment?.active ?? 'development',
    profile: resolveActiveTargetProfile(config.targetPolicy?.profile),
    config: config.targetPolicy,
    candidates: activeTargetCandidates(input),
  });
}

/** Policy for an in-process navigation check. Null when this process has no explicit base URL. */
export function activeTargetPolicy(): TargetPolicy | null {
  const base = process.env.QA_PLAYWRIGHT_BASE_URL?.trim() || process.env.QA_WEBSITE_URL?.trim() || '';
  if (!base) return null;
  try {
    const config = loadConfig();
    return buildTargetPolicy({
      projectId: resolveProjectId({ env: process.env.QA_PROJECT, config: config.project }),
      environmentName: process.env.QA_ENVIRONMENT?.trim() || config.environment?.active || 'development',
      baseUrl: base,
      profile: resolveActiveTargetProfile(config.targetPolicy?.profile),
      config: config.targetPolicy,
    });
  } catch {
    return null;
  }
}
