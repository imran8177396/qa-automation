import { isLoopbackUrl } from '../../orchestrator/resolve-url';
import { hostOf, buildTargetPolicy, TargetPolicyError } from './policy';
import type { TargetPolicy, TargetPolicyConfig, TargetProfile } from './types';

export type TargetCandidateSource =
  | 'cli'
  | 'playwright-env'
  | 'website-env'
  | 'last-target'
  | 'config-environment'
  | 'config-website'
  | 'discovery-seed'
  | 'playwright-base-url'
  | 'example-test';

export interface TargetCandidate {
  source: TargetCandidateSource;
  url: string;
  projectId?: string | null;
}

export interface TargetPolicyValidation {
  ok: boolean;
  errors: string[];
  policy: TargetPolicy | null;
}

function hostLabel(url: string): string {
  return hostOf(url) ?? 'unparsed';
}

/**
 * Explicit sources only. Discovery seeds, example specs, implicit loopback
 * `playwright.baseURL`, and another project's last-target are not fallbacks.
 * Disagreeing hosts fail. A missing product URL fails.
 */
export function validateTargetCandidates(input: {
  projectId: string;
  environmentName: string;
  profile?: TargetProfile;
  config?: TargetPolicyConfig | null;
  candidates: TargetCandidate[];
}): TargetPolicyValidation {
  const errors: string[] = [];
  const profile = input.profile ?? input.config?.profile ?? 'product';
  const accepted: TargetCandidate[] = [];

  for (const candidate of input.candidates) {
    const url = candidate.url?.trim() ?? '';
    if (!url) continue;
    if (candidate.source === 'example-test') {
      errors.push('Example or demo tests cannot supply the project target URL.');
      continue;
    }
    if (candidate.source === 'discovery-seed') {
      continue;
    }
    if (candidate.source === 'playwright-base-url') {
      if (profile === 'fixture' && isLoopbackUrl(url)) {
        accepted.push({ ...candidate, url });
      }
      continue;
    }
    if (candidate.source === 'last-target' && candidate.projectId && candidate.projectId !== input.projectId) {
      errors.push(
        `Last-target belongs to project ${candidate.projectId} and cannot resolve project ${input.projectId}.`
      );
      continue;
    }
    accepted.push({ ...candidate, url });
  }

  const seeds = input.candidates.filter((row) => row.source === 'discovery-seed' && row.url.trim());
  const ignoredLoopback = input.candidates.some(
    (row) => row.source === 'playwright-base-url' && row.url.trim() && profile !== 'fixture'
  );
  const hosts = new Set(accepted.map((row) => hostLabel(row.url)));
  if (hosts.size > 1) {
    const detail = accepted.map((row) => `${row.source}=${hostLabel(row.url)}`).join(', ');
    errors.push(`Target sources disagree (${detail}). Preflight will not pick one.`);
  }

  if (accepted.length === 0) {
    if (seeds.length > 0) {
      errors.push('A discovery seed is a stale artifact and cannot supply the target URL. REQUIRES_CONFIGURATION.');
    } else if (ignoredLoopback) {
      errors.push(
        'Implicit loopback playwright.baseURL is not a product target. Set --url or the project website URL. REQUIRES_CONFIGURATION.'
      );
    } else {
      errors.push('No project target URL is configured. Refusing to fall back to a default host. REQUIRES_CONFIGURATION.');
    }
  }

  const chosen = accepted[0];
  if (chosen && seeds.length > 0) {
    for (const seed of seeds) {
      if (hostLabel(seed.url) !== hostLabel(chosen.url)) {
        errors.push(
          `Stale discovery seed host ${hostLabel(seed.url)} conflicts with configured target host ${hostLabel(chosen.url)}.`
        );
      }
    }
  }

  if (errors.length > 0 || !chosen) {
    return { ok: false, errors, policy: null };
  }

  try {
    const policy = buildTargetPolicy({
      projectId: input.projectId,
      environmentName: input.environmentName,
      baseUrl: chosen.url,
      profile,
      config: input.config,
    });
    return { ok: true, errors: [], policy };
  } catch (error) {
    const message = error instanceof TargetPolicyError ? error.message : String(error);
    return { ok: false, errors: [message], policy: null };
  }
}
