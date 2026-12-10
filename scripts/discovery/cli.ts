import { loadConfig } from '../lib/load-config';
import { loadRuntimeEnv } from '../lib/load-runtime-env';
import { persistCliWebsiteUrl, readLastTargetUrl } from '../lib/last-target';
import { describeInvalidWebsiteUrl, readExistingSeedUrl, resolveOrchestratorUrl } from '../orchestrator/resolve-url';

/** Throw before any crawl when the target is malformed (e.g. "https://https://site/"). */
function assertUsableWebsiteUrl(url: string): void {
  const reason = describeInvalidWebsiteUrl(url);
  if (reason) {
    throw new Error(`${reason}\nNothing was crawled. Example: npm run discover -- --url "https://your-site.com/"`);
  }
}

export function resolveDiscoverUrl(
  argv = process.argv.slice(2),
  options?: { lastTargetUrl?: string | null; envUrl?: string | null; existingSeed?: string | null }
): { url: string; maxPages?: number; cliUrl?: string } {
  loadRuntimeEnv();

  const cleaned = argv.filter((arg) => arg !== '--');
  const maxPagesArg = cleaned.find((arg) => arg.startsWith('--max-pages='));
  const parsedMaxPages = maxPagesArg ? Number(maxPagesArg.split('=')[1]) : undefined;
  if (parsedMaxPages !== undefined && !Number.isFinite(parsedMaxPages)) {
    throw new Error(`Invalid --max-pages value: ${maxPagesArg}`);
  }
  const maxPages = parsedMaxPages;

  const urlEq = cleaned.find((arg) => arg.startsWith('--url='));
  const urlFlagIndex = cleaned.findIndex((arg) => arg === '--url');
  const urlFromFlag = urlEq
    ? urlEq.slice('--url='.length)
    : urlFlagIndex >= 0
    ? cleaned[urlFlagIndex + 1]
    : undefined;
  const positional = cleaned.find((arg, index) => {
    if (arg.startsWith('--')) return false;
    if (urlFlagIndex >= 0 && index === urlFlagIndex + 1) return false;
    return true;
  });
  const cliUrl = urlFromFlag || positional;

  if (cliUrl) {
    assertUsableWebsiteUrl(cliUrl);
    return { url: cliUrl, maxPages, cliUrl };
  }

  const config = loadConfig();
  const url = resolveOrchestratorUrl({
    playwrightEnvUrl:
      options?.envUrl !== undefined
        ? undefined
        : process.env.QA_PLAYWRIGHT_BASE_URL,
    envUrl: options?.envUrl !== undefined ? options.envUrl ?? undefined : process.env.QA_WEBSITE_URL,
    lastTargetUrl: options?.lastTargetUrl !== undefined ? options.lastTargetUrl : readLastTargetUrl(),
    websiteUrl: config.urls.website,
    playwrightBaseUrl: config.playwright.baseURL,
    existingSeed: options?.existingSeed !== undefined ? options.existingSeed : readExistingSeedUrl(),
  });
  if (!url) {
    throw new Error(
      'Usage: npm run discover -- <url> [--url=<url>] [--max-pages=N] (or set urls.website in qa.config.json)'
    );
  }
  // Env vars or a stale discovery seed can still carry a malformed target.
  assertUsableWebsiteUrl(url);
  return { url, maxPages };
}

/** CLI entry helper: resolve, then persist a new `--url` / positional target. */
export function resolveAndPersistDiscoverUrl(
  argv = process.argv.slice(2)
): { url: string; maxPages?: number; cliUrl?: string } {
  const resolved = resolveDiscoverUrl(argv);
  persistCliWebsiteUrl(resolved.cliUrl);
  return resolved;
}
