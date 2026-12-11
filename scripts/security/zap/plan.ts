import fs from 'fs';
import path from 'path';
import type { QaConfig } from '../../types';

export interface ZapSettings {
  enabled: boolean;
  authorized: boolean;
  runtime: 'executable' | 'docker';
  executable: string;
  dockerImage: string;
  profile: 'baseline' | 'full';
  activeScan: boolean;
  allowActiveHosts: string[];
  excludePaths: string[];
  timeoutMs: number;
  maxDurationMinutes: number;
  openApiFile: string;
  graphqlFile: string;
  graphqlEndpoint: string;
  authentication: {
    enabled: boolean;
    loginUrl: string;
    usernameEnv: string;
    passwordEnv: string;
  };
}

const DEFAULTS: ZapSettings = {
  enabled: false,
  authorized: false,
  runtime: 'executable',
  executable: '',
  dockerImage: 'ghcr.io/zaproxy/zaproxy:stable',
  profile: 'baseline',
  activeScan: false,
  allowActiveHosts: [],
  excludePaths: [],
  timeoutMs: 600_000,
  maxDurationMinutes: 5,
  openApiFile: '',
  graphqlFile: '',
  graphqlEndpoint: '',
  authentication: {
    enabled: false,
    loginUrl: '',
    usernameEnv: 'ZAP_USERNAME',
    passwordEnv: 'ZAP_PASSWORD',
  },
};

function positive(value: unknown, fallback: number, cap: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(Math.floor(n), cap);
}

export function resolveZapSettings(config: QaConfig): ZapSettings {
  const raw = config.security?.zap;
  if (!raw) return { ...DEFAULTS, authentication: { ...DEFAULTS.authentication } };
  return {
    enabled: raw.enabled === true,
    authorized: raw.authorized === true,
    runtime: raw.runtime === 'docker' ? 'docker' : 'executable',
    executable: (raw.executable ?? process.env.ZAP_EXECUTABLE ?? '').trim(),
    dockerImage: (raw.dockerImage ?? DEFAULTS.dockerImage).trim() || DEFAULTS.dockerImage,
    profile: raw.profile === 'full' ? 'full' : 'baseline',
    activeScan: raw.activeScan === true,
    allowActiveHosts: (raw.allowActiveHosts ?? []).map((host) => host.toLowerCase()),
    excludePaths: raw.excludePaths ?? [],
    timeoutMs: positive(raw.timeoutMs, DEFAULTS.timeoutMs, 30 * 60 * 1000),
    maxDurationMinutes: positive(raw.maxDurationMinutes, DEFAULTS.maxDurationMinutes, 30),
    openApiFile: (raw.openApiFile ?? '').trim(),
    graphqlFile: (raw.graphqlFile ?? '').trim(),
    graphqlEndpoint: (raw.graphqlEndpoint ?? '').trim(),
    authentication: {
      enabled: raw.authentication?.enabled === true,
      loginUrl: (raw.authentication?.loginUrl ?? '').trim(),
      usernameEnv: (raw.authentication?.usernameEnv ?? 'ZAP_USERNAME').trim() || 'ZAP_USERNAME',
      passwordEnv: (raw.authentication?.passwordEnv ?? 'ZAP_PASSWORD').trim() || 'ZAP_PASSWORD',
    },
  };
}

export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

/** Active scanning stays off unless profile, opt-in, and host scope all agree. */
export function activeScanPermitted(settings: ZapSettings, target: string): { allowed: boolean; reason: string } {
  if (settings.profile !== 'full' || !settings.activeScan) {
    return { allowed: false, reason: 'Active scan is off. Baseline passive jobs only.' };
  }
  let host = '';
  try {
    host = new URL(target).hostname.toLowerCase();
  } catch {
    return { allowed: false, reason: 'Target URL is not valid. Active scan was not started.' };
  }
  if (isLoopbackHost(host) || settings.allowActiveHosts.includes(host)) {
    return { allowed: true, reason: `Active scan is authorized for ${host}.` };
  }
  return {
    allowed: false,
    reason: `Active scan is not authorized for ${host}. Add the host to security.zap.allowActiveHosts.`,
  };
}

export function yamlQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Automation Framework plan. Secrets are ${ENV} references only.
 * Jobs follow https://www.zaproxy.org/docs/desktop/addons/automation-framework/
 */
export function buildZapPlan(input: {
  settings: ZapSettings;
  target: string;
  reportDir: string;
  reportFile: string;
}): { yaml: string; activeIncluded: boolean; skipped: string[] } {
  const skipped: string[] = [];
  const active = activeScanPermitted(input.settings, input.target);
  if (!active.allowed && input.settings.profile === 'full' && input.settings.activeScan) {
    skipped.push(active.reason);
  }
  const exclude = input.settings.excludePaths.map((item) => `        - ${yamlQuote(item)}`).join('\n');
  const auth = input.settings.authentication.enabled
    ? `
      authentication:
        method: manual
        parameters: {}
      users:
        - name: zap-user
          credentials:
            username: \${${input.settings.authentication.usernameEnv}}
            password: \${${input.settings.authentication.passwordEnv}}`
    : '';
  const jobs: string[] = [];
  if (input.settings.openApiFile) {
    jobs.push(`  - type: openapi
    parameters:
      apiFile: ${yamlQuote(path.resolve(input.settings.openApiFile))}
      targetUrl: ${yamlQuote(input.target)}
      context: target`);
  }
  if (input.settings.graphqlFile || input.settings.graphqlEndpoint) {
    jobs.push(`  - type: graphql
    parameters:
      endpoint: ${yamlQuote(input.settings.graphqlEndpoint || input.target)}
      schemaFile: ${yamlQuote(input.settings.graphqlFile)}
      queryGenEnabled: false`);
  }
  jobs.push(`  - type: spider
    parameters:
      context: target
      maxDuration: ${input.settings.maxDurationMinutes}`);
  jobs.push(`  - type: passiveScan-wait
    parameters:
      maxDuration: ${input.settings.maxDurationMinutes}`);
  if (active.allowed) {
    jobs.push(`  - type: activeScan
    parameters:
      context: target
      maxScanDurationInMins: ${input.settings.maxDurationMinutes}`);
  }
  jobs.push(`  - type: report
    parameters:
      template: traditional-json
      reportDir: ${yamlQuote(input.reportDir)}
      reportFile: ${yamlQuote(input.reportFile)}
      reportTitle: ZAP QA scan
      displayReport: false`);

  const yaml = `env:
  contexts:
    - name: target
      urls:
        - ${yamlQuote(input.target)}
      includePaths:
        - ${yamlQuote(`${new URL(input.target).origin}.*`)}
      excludePaths:
${exclude || '        []'}
${auth}
  parameters:
    failOnError: true
    failOnWarning: false
    progressToStdout: true
jobs:
${jobs.join('\n')}
`;
  return { yaml, activeIncluded: active.allowed, skipped };
}

export function executableLooksPresent(filePath: string): boolean {
  return Boolean(filePath) && fs.existsSync(filePath);
}
