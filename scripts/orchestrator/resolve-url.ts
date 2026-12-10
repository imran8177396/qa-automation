import { PATHS } from '../lib/paths';
import { readJsonIfExists } from '../discovery/write-json';
import type { PageMap } from '../discovery/page-map';
import {
  resolveEnvironmentEndpoints,
  type EnvironmentsConfig,
} from '../core/platform/environment';

export function parseOrchestratorCli(argv: string[] = process.argv.slice(2)): {
  url: string | undefined;
  failFast: boolean;
  keepArtifacts: boolean;
  /** Explicit quick check. Absent means a full run. */
  fast: boolean;
  extraArgs: string[];
} {
  const cleaned = argv.filter((arg) => arg !== '--');
  const failFast = cleaned.includes('--fail-fast');
  const keepArtifacts = cleaned.includes('--keep-artifacts');
  const fast = cleaned.includes('--fast');
  const consumed = new Set<number>();
  let url: string | undefined;

  const eqIndex = cleaned.findIndex((arg) => arg.startsWith('--url='));
  if (eqIndex >= 0) {
    url = cleaned[eqIndex].slice('--url='.length);
    consumed.add(eqIndex);
  } else {
    const flagIndex = cleaned.findIndex((arg) => arg === '--url');
    const flagValue = flagIndex >= 0 ? cleaned[flagIndex + 1] : undefined;
    if (flagIndex >= 0 && flagValue && !flagValue.startsWith('--')) {
      url = flagValue;
      consumed.add(flagIndex);
      consumed.add(flagIndex + 1);
    } else {
      const positionalIndex = cleaned.findIndex((arg) => !arg.startsWith('--'));
      if (positionalIndex >= 0) {
        url = cleaned[positionalIndex];
        consumed.add(positionalIndex);
      }
    }
  }

  const extraArgs = cleaned.filter((arg, index) => {
    if (consumed.has(index)) return false;
    if (arg === '--fail-fast' || arg === '--keep-artifacts' || arg === '--fast') return false;
    return arg.startsWith('--');
  });

  return {
    url,
    failFast,
    keepArtifacts,
    fast,
    extraArgs,
  };
}

/** Drop `--url` / positional website target so leftover args can be passed to Playwright. */
export function stripWebsiteTargetArgs(argv: string[]): string[] {
  const { url } = parseOrchestratorCli(argv);
  const out: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (arg.startsWith('--url=')) continue;
    if (arg === '--url') {
      i += 1;
      continue;
    }
    if (url && arg === url) continue;
    out.push(arg);
  }
  return out;
}

export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
}

/**
 * Corrected form of a URL whose scheme was typed more than once
 * (`https://https://site.test//` → `https://site.test/`). Null when the value
 * has no repeated scheme or the corrected value is still not a usable URL.
 */
function suggestRepeatedSchemeFix(value: string): string | null {
  const schemes: string[] = [];
  let rest = value;
  for (;;) {
    const match = /^(https?):\/*/i.exec(rest);
    if (!match) break;
    schemes.push(match[1].toLowerCase());
    rest = rest.slice(match[0].length);
  }
  if (schemes.length < 2) return null;
  const scheme = schemes[schemes.length - 1];
  while (rest.endsWith('//')) rest = rest.slice(0, -1);
  if (!rest) return null;
  const candidate = `${scheme}://${rest}`;
  try {
    const host = new URL(candidate).hostname.toLowerCase();
    if (!host || host === 'http' || host === 'https') return null;
  } catch {
    return null;
  }
  return candidate;
}

/**
 * Why a website target cannot be tested, or null when it is a usable http(s) URL.
 * Catches the doubled-scheme paste (`https://https://site.test//`) that parses
 * as host `https` and sends every stage to a site that does not exist.
 */
export function describeInvalidWebsiteUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Website URL is empty.';
  const suggestion = suggestRepeatedSchemeFix(trimmed);
  const hint = suggestion ? ` Did you mean ${suggestion} ?` : '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return `Website URL "${trimmed}" is not a valid URL.${hint}`;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return `Website URL "${trimmed}" must start with http:// or https://.${hint}`;
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'http' || host === 'https') {
    return `Website URL "${trimmed}" has the scheme written more than once, so its host reads as "${host}".${hint}`;
  }
  if (parsed.pathname.includes('://')) {
    return `Website URL "${trimmed}" contains a second "://" in its path; the URL looks pasted twice.${hint}`;
  }
  return null;
}

export function isLoopbackUrl(value: string): boolean {
  try {
    return isLoopbackHost(new URL(value).hostname);
  } catch {
    return false;
  }
}

export function readExistingSeedUrl(): string | null {
  try {
    return readJsonIfExists<PageMap>(PATHS.pageMapFile)?.seedUrl || null;
  } catch {
    return null;
  }
}

export interface ResolveWebsiteTargetOptions {
  /** 1. CLI `--url=` / positional (orchestrator already exports this as env when set). */
  cliUrl?: string;
  /** 2. `QA_PLAYWRIGHT_BASE_URL` */
  playwrightEnvUrl?: string;
  /** 3. `QA_WEBSITE_URL` */
  websiteEnvUrl?: string;
  /**
   * Alias of `websiteEnvUrl` for older callers that passed a single env URL.
   * Ignored when `websiteEnvUrl` is set.
   */
  envUrl?: string;
  /** 4. persisted `qa.last-target.json` */
  lastTargetUrl?: string | null;
  /**
   * 5. discovery seed — pass only from orchestrator / discover / security.
   * Do not pass a stale seed into Playwright configs or generators.
   */
  existingSeed?: string | null;
  /** 6. `playwright.baseURL` — used only when the value is loopback. */
  playwrightBaseUrl?: string;
  /**
   * 7. Config-URL tier: `environments[active].websiteUrl` when a non-empty http(s) URL,
   * else `qa.config.json` `urls.website` (may be empty — never invent a public demo).
   */
  websiteUrl: string;
  /**
   * Optional `qa.config.json` `environments` — used only at the config-URL tier
   * (after CLI / env / last-target / seed / loopback). Does not beat those sources.
   */
  environments?: EnvironmentsConfig | null;
  /** Active environment name for the environments map lookup. */
  activeEnvironment?: string | null;
}

/**
 * Single website-target resolution for the whole engine.
 *
 * Order:
 * 1. CLI `--url` / positional
 * 2. `QA_PLAYWRIGHT_BASE_URL`
 * 3. `QA_WEBSITE_URL`
 * 4. `qa.last-target.json`
 * 5. existing discovery seed (only when `existingSeed` is passed — orchestrator/discover)
 * 6. loopback `playwright.baseURL` ONLY when that value is loopback
 * 7. active `environments[active].websiteUrl` if non-empty http(s), else `urls.website`
 *    (empty is valid; callers must fail with REQUIRES_CONFIGURATION)
 *
 * Callers pass `lastTargetUrl: readLastTargetUrl()` — this function does not
 * read the persist file itself (keeps unit tests hermetic).
 * Never defaults to a public demo host.
 */
export function resolveWebsiteTarget(options: ResolveWebsiteTargetOptions): string {
  const cli = options.cliUrl?.trim();
  if (cli) return cli;

  const playwrightEnv = options.playwrightEnvUrl?.trim();
  if (playwrightEnv) return playwrightEnv;

  const websiteEnv = (options.websiteEnvUrl ?? options.envUrl)?.trim();
  if (websiteEnv) return websiteEnv;

  const lastTarget = options.lastTargetUrl?.trim();
  if (lastTarget) return lastTarget;

  const seed = options.existingSeed?.trim();
  if (seed) return seed;

  if (options.playwrightBaseUrl && isLoopbackUrl(options.playwrightBaseUrl)) {
    return options.playwrightBaseUrl.replace(/\/?$/, '/');
  }

  return resolveEnvironmentEndpoints({
    active: options.activeEnvironment,
    environments: options.environments,
    fallbackWebsite: options.websiteUrl,
    fallbackApi: '',
  }).websiteUrl;
}

/**
 * Orchestrator / discover alias of {@link resolveWebsiteTarget}.
 * Prefer `resolveWebsiteTarget` in new code.
 */
export function resolveOrchestratorUrl(options: ResolveWebsiteTargetOptions): string {
  return resolveWebsiteTarget(options);
}

/**
 * Documented API base: `QA_API_URL` if set, else active
 * `environments[active].apiUrl` if non-empty http(s), else `urls.api`.
 * Never points the API at the website URL.
 */
export function resolveApiUrl(options?: {
  envUrl?: string;
  apiUrl?: string;
  /** Optional `qa.config.json` `environments` — used only after `QA_API_URL`. */
  environments?: EnvironmentsConfig | null;
  activeEnvironment?: string | null;
}): string {
  const fromEnv = (options?.envUrl ?? process.env.QA_API_URL)?.trim();
  if (fromEnv) return fromEnv.replace(/\/+$/, '');
  const fromConfig = resolveEnvironmentEndpoints({
    active: options?.activeEnvironment,
    environments: options?.environments,
    fallbackWebsite: '',
    fallbackApi: options?.apiUrl ?? '',
  }).apiUrl;
  return fromConfig.replace(/\/+$/, '');
}
