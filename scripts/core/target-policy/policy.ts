import { isLoopbackHost } from '../../orchestrator/resolve-url';
import { redactSecrets } from '../safety-policy';
import { demoPomSpecsEnabled, fixtureSessionSpecEnabled, isDemoPomSpec, isFixtureSessionSpec } from './catalog';
import {
  TARGET_POLICY_SCHEMA,
  type TargetPolicy,
  type TargetPolicyConfig,
  type TargetProfile,
} from './types';

const DEFAULT_CATEGORIES = [
  'functional',
  'ui',
  'api',
  'accessibility',
  'seo',
  'content',
  'security',
  'performance',
  'visual',
  'responsive',
];

export class TargetPolicyError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'TargetPolicyError';
    this.code = code;
  }
}

export function hostOf(value: string | null | undefined): string | null {
  const text = String(value ?? '').trim();
  if (!text) return null;
  try {
    return new URL(text).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function originOfUrl(value: string | null | undefined): string | null {
  const text = String(value ?? '').trim();
  if (!text) return null;
  try {
    return new URL(text).origin.toLowerCase();
  } catch {
    return null;
  }
}

export function hostsInText(value: string | null | undefined): string[] {
  const text = String(value ?? '');
  const found = new Set<string>();
  const pattern = /https?:\/\/[^\s"'<>)]+/gi;
  for (const match of text.matchAll(pattern)) {
    const host = hostOf(match[0]);
    if (host) found.add(host);
  }
  return [...found];
}

export function buildTargetPolicy(input: {
  projectId: string;
  environmentName: string;
  baseUrl: string;
  config?: TargetPolicyConfig | null;
  profile?: TargetProfile;
}): TargetPolicy {
  const config = input.config ?? {};
  const profile = input.profile ?? config.profile ?? 'product';
  const baseHost = hostOf(input.baseUrl);
  if (profile === 'fixture' && baseHost && !isLoopbackHost(baseHost)) {
    throw new TargetPolicyError(
      'base-host',
      `The fixture profile only targets a loopback host (127.0.0.1, localhost, ::1); base host ${baseHost} is not loopback.`
    );
  }
  const configuredHosts = (config.allowedHosts ?? []).map((host) => host.trim().toLowerCase()).filter(Boolean);
  // Fixture runs (CI) hit only the local fixture site; the product allowedHosts never apply to them.
  const useBaseHostOnly = profile === 'fixture' || configuredHosts.length === 0;
  const allowedHosts = useBaseHostOnly ? (baseHost ? [baseHost] : []) : configuredHosts;
  if (baseHost && !allowedHosts.includes(baseHost)) {
    throw new TargetPolicyError(
      'base-host',
      `Base host ${baseHost} is not in the target policy allowed hosts (${allowedHosts.join(', ') || 'none'}).`
    );
  }
  const protocols = config.permittedProtocols?.length ? config.permittedProtocols : (['https', 'http'] as Array<'http' | 'https'>);
  if (input.baseUrl.trim()) {
    const protocol = new URL(input.baseUrl).protocol.replace(':', '') as 'http' | 'https';
    if (protocol !== 'http' && protocol !== 'https') {
      throw new TargetPolicyError('protocol', `Protocol ${protocol} is not permitted.`);
    }
    if (!protocols.includes(protocol)) {
      throw new TargetPolicyError('protocol', `Protocol ${protocol} is not permitted by the target policy.`);
    }
  }
  return {
    schema: TARGET_POLICY_SCHEMA,
    projectId: input.projectId.trim() || 'default',
    environmentName: input.environmentName.trim() || 'development',
    profile,
    baseUrl: input.baseUrl.trim(),
    allowedHosts,
    permittedProtocols: protocols,
    permittedTestCategories: config.permittedTestCategories?.length ? config.permittedTestCategories : DEFAULT_CATEGORIES,
    externalDependencies: config.externalDependencies ?? [],
    safety: {
      allowFormSubmit: config.safety?.allowFormSubmit === true,
      allowDestructive: config.safety?.allowDestructive === true,
      allowIntrusiveSecurity: config.safety?.allowIntrusiveSecurity === true,
    },
    authentication: config.authentication
      ? {
          required: config.authentication.required === true,
          loginPath: config.authentication.loginPath,
          usernameEnv: config.authentication.usernameEnv ?? 'QA_USERNAME',
          passwordEnv: config.authentication.passwordEnv ?? 'QA_PASSWORD',
        }
      : undefined,
  };
}

export function isHostAllowed(host: string, policy: TargetPolicy): boolean {
  const normalized = host.trim().toLowerCase();
  if (policy.allowedHosts.includes(normalized)) return true;
  return policy.externalDependencies.some((row) => row.host.trim().toLowerCase() === normalized);
}

export function evaluateNavigation(
  target: string,
  policy: TargetPolicy
): { allowed: boolean; reason: string; host: string | null } {
  const text = target.trim();
  if (!text) {
    return { allowed: false, reason: 'Navigation target is empty.', host: null };
  }
  if (/^(javascript|data|file):/i.test(text)) {
    return { allowed: false, reason: `Protocol for ${text.split(':')[0]} is not permitted.`, host: null };
  }
  let parsed: URL;
  try {
    parsed = new URL(text, policy.baseUrl || 'http://policy.invalid/');
  } catch {
    return { allowed: false, reason: `Navigation target ${JSON.stringify(text)} is not a URL.`, host: null };
  }
  const protocol = parsed.protocol.replace(':', '');
  if (protocol !== 'http' && protocol !== 'https') {
    return { allowed: false, reason: `Protocol ${protocol} is not permitted.`, host: parsed.hostname };
  }
  if (!policy.permittedProtocols.includes(protocol as 'http' | 'https')) {
    return { allowed: false, reason: `Protocol ${protocol} is not permitted by the target policy.`, host: parsed.hostname };
  }
  const host = parsed.hostname.toLowerCase();
  if (!isHostAllowed(host, policy)) {
    return {
      allowed: false,
      reason: `Host ${host} is outside project ${policy.projectId} allowed hosts.`,
      host,
    };
  }
  return { allowed: true, reason: `Host ${host} is allowed for project ${policy.projectId}.`, host };
}

export function assertNavigationAllowed(target: string, policy: TargetPolicy): void {
  const decision = evaluateNavigation(target, policy);
  if (!decision.allowed) {
    throw new TargetPolicyError('navigation', decision.reason);
  }
}

export type ProjectAction = 'form-submit' | 'destructive' | 'intrusive-security';

export function assertProjectActionPermitted(action: ProjectAction, policy: TargetPolicy): void {
  if (action === 'form-submit' && !policy.safety.allowFormSubmit) {
    throw new TargetPolicyError('safety', 'Form submit is not authorized by the project safety policy.');
  }
  if (action === 'destructive' && !policy.safety.allowDestructive) {
    throw new TargetPolicyError('safety', 'Destructive actions are not authorized by the project safety policy.');
  }
  if (action === 'intrusive-security' && !policy.safety.allowIntrusiveSecurity) {
    throw new TargetPolicyError('safety', 'Intrusive security checks are not authorized by the project safety policy.');
  }
}

export interface BoundExecution {
  projectId?: string | null;
  environmentId?: string | null;
  runId?: string | null;
  targetUrl?: string | null;
  specFile?: string | null;
  title?: string | null;
  errorMessage?: string | null;
}

export function executionBelongsToProject(
  row: BoundExecution,
  policy: TargetPolicy,
  expected?: { runId?: string | null }
): { include: boolean; reason: string } {
  if (row.projectId && row.projectId !== policy.projectId) {
    return { include: false, reason: `Result project ${row.projectId} is not ${policy.projectId}.` };
  }
  if (row.environmentId && row.environmentId !== policy.environmentName) {
    return { include: false, reason: `Result environment ${row.environmentId} is not ${policy.environmentName}.` };
  }
  if (expected?.runId && row.runId && row.runId !== expected.runId) {
    return { include: false, reason: `Result run ${row.runId} is not ${expected.runId}.` };
  }
  if (isDemoPomSpec(row.specFile) && !demoPomSpecsEnabled(policy)) {
    return {
      include: false,
      reason: `${row.specFile} is a Sauce Demo POM spec and this policy profile is ${policy.profile}.`,
    };
  }
  if (isFixtureSessionSpec(row.specFile) && !fixtureSessionSpecEnabled(policy)) {
    return {
      include: false,
      reason: 'Fixture session-lifecycle results are not product authentication evidence.',
    };
  }
  const hosts = [...hostsInText(row.title), ...hostsInText(row.targetUrl)];
  const targetHost = hostOf(row.targetUrl);
  if (targetHost) hosts.push(targetHost);
  for (const host of hosts) {
    if (!isHostAllowed(host, policy)) {
      return { include: false, reason: `Host ${host} is outside the project target policy.` };
    }
  }
  return { include: true, reason: 'Result matches the project target policy.' };
}

export function redactReportText(value: string): string {
  return String(redactSecrets(value));
}

export function sessionArtifactMatchesTarget(
  artifact: { baseURL?: string | null; seedUrl?: string | null },
  targetUrl: string
): boolean {
  const artifactOrigin = originOfUrl(artifact.baseURL || artifact.seedUrl || '');
  const targetOrigin = originOfUrl(targetUrl);
  if (!artifactOrigin || !targetOrigin) return false;
  return artifactOrigin === targetOrigin;
}

export function loopbackFixtureOnProductTarget(artifactUrl: string, productUrl: string): boolean {
  const artifactHost = hostOf(artifactUrl);
  const productHost = hostOf(productUrl);
  if (!artifactHost || !productHost) return false;
  return isLoopbackHost(artifactHost) && !isLoopbackHost(productHost);
}
