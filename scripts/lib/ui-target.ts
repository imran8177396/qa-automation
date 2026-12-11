import { loadConfig } from './load-config';
import { isLoopbackUrl, resolveWebsiteTarget } from '../orchestrator/resolve-url';
import { readLastTargetUrl } from './last-target';
import { normalizePlaywrightBaseUrl, originOf } from './suite-origin';
import { DEMO_POM_SPEC_FILES, SAUCE_DEMO_HOST } from '../core/target-policy/catalog';
import { hostOf } from '../core/target-policy/policy';
import type { TargetProfile } from '../core/target-policy/types';
import type { QaConfig } from '../types';

export interface ResolvedUiTarget {
  url: string;
  origin: string;
  isLoopback: boolean;
  source: 'env' | 'last-target' | 'config';
}

/**
 * URL every UI suite (e2e, generated, visual, responsive, a11y, workflows) must hit.
 * Delegates to {@link resolveWebsiteTarget} (no discovery seed): Playwright env,
 * then `QA_WEBSITE_URL`, then last-target, then loopback `playwright.baseURL`,
 * then `urls.website`. Never invents a fixture origin when a live URL is configured.
 */
export function resolveUiTarget(
  config: QaConfig = loadConfig(),
  options?: { lastTargetUrl?: string | null }
): ResolvedUiTarget {
  const playwrightEnv = process.env.QA_PLAYWRIGHT_BASE_URL?.trim() || '';
  const websiteEnv = process.env.QA_WEBSITE_URL?.trim() || '';
  const lastTarget =
    options?.lastTargetUrl !== undefined ? options.lastTargetUrl : readLastTargetUrl();
  const url = normalizePlaywrightBaseUrl(
    resolveWebsiteTarget({
      playwrightEnvUrl: playwrightEnv,
      websiteEnvUrl: websiteEnv,
      lastTargetUrl: lastTarget,
      playwrightBaseUrl: config.playwright?.baseURL,
      websiteUrl: config.urls.website,
      environments: config.environments,
      activeEnvironment: config.environment?.active,
    })
  );
  return {
    url,
    origin: originOf(url),
    isLoopback: isLoopbackUrl(url),
    source: playwrightEnv || websiteEnv ? 'env' : lastTarget ? 'last-target' : 'config',
  };
}

export function isFixtureUiTarget(
  config?: QaConfig,
  options?: { lastTargetUrl?: string | null; resolvedUrl?: string }
): boolean {
  if (options?.resolvedUrl) return isLoopbackUrl(options.resolvedUrl);
  return resolveUiTarget(config, options).isLoopback;
}

/**
 * Hand-written specs whose locators were written for one sample site.
 * Product runs never include them — coverage for the current target comes from
 * discovery-driven and generic suites against `resolveUiTarget()`.
 */
export const SITE_SPECIFIC_LOCATOR_SPEC_FILES = DEMO_POM_SPEC_FILES;

/** Local fixture self-check. Not product coverage for a live origin. */
export const FIXTURE_SELF_CHECK_SPEC_FILES = ['example.spec.ts'] as const;

/**
 * Playwright `testIgnore` globs so product suites execute only the resolved
 * target (`--url` / env / last-target / urls.website). No second website is mixed in.
 */
export function playwrightProductSpecIgnore(
  config?: QaConfig,
  options?: { lastTargetUrl?: string | null; resolvedUrl?: string; profile?: TargetProfile }
): string[] {
  const resolved = options?.resolvedUrl ?? (config ? resolveUiTarget(config, options).url : '');
  const profile = options?.profile ?? 'product';
  const demoAllowed = profile === 'demo' && hostOf(resolved) === SAUCE_DEMO_HOST;
  const ignore: string[] = [];
  if (!demoAllowed) {
    for (const file of SITE_SPECIFIC_LOCATOR_SPEC_FILES) ignore.push(`**/${file}`);
  }
  if (profile !== 'fixture') {
    ignore.push('**/auth/session-lifecycle.spec.ts');
  }
  if (!isFixtureUiTarget(config, options)) {
    for (const file of FIXTURE_SELF_CHECK_SPEC_FILES) {
      ignore.push(`**/${file}`);
    }
  }
  return ignore;
}
