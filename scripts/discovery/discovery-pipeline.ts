import { normalizeUrl } from '../core/scope';
import { crawl } from './crawler';
import type { CrawlOptions } from './types';
import { mergeDiscoveryResults } from './merge-discovery';
import { bootstrapDiscoverySession } from './session-bootstrap';
import type { DiscoveryResult } from './types';
import { logStep, logSuccess, logWarn } from '../lib/logger';
import {
  resolveCredentialsForAuthentication,
  credentialsFromEnv,
  type CredentialSource,
} from '../auth/credential-resolver';
import { isAuthenticationRequiredFromDiscovery } from '../orchestrator/authentication-integration';
import { loadConfig } from '../lib/load-config';
import { resolveAuthConfig } from '../auth/config';
import { persistSessionWithBinding, targetOrigin } from '../auth/session-binding';
import { writePublicClassification } from '../intelligence/public-classification';

/**
 * Discovery lifecycle:
 * PUBLIC DISCOVERY → AUTHENTICATION DETECTION (per page) → AUTHENTICATION → AUTHENTICATED DISCOVERY → MERGE
 */
export interface PhasedDiscoveryOutcome {
  result: DiscoveryResult;
  credentialsSource: CredentialSource;
}

/** Where the pipeline writes its side artifacts. Defaults are the project reports/ file and auth session folder. */
export interface PhasedDiscoveryOutputs {
  publicClassificationFile?: string;
  sessionDir?: string;
}

export async function runPhasedDiscovery(
  seedUrl: string,
  options: CrawlOptions,
  outputs: PhasedDiscoveryOutputs = {}
): Promise<PhasedDiscoveryOutcome> {
  let credentialsSource: CredentialSource = 'none';
  logStep('Public discovery (unauthenticated crawl pass)');
  const publicResult = await crawl(seedUrl, {
    ...options,
    crawlMode: 'public-only',
    credentials: null,
  });

  logStep('Public website classification (interim — final plan waits for merge + inventory)');
  writePublicClassification(publicResult, undefined, outputs.publicClassificationFile);

  logStep('Authentication detection recorded on public discovery pages');

  const authRequired = isAuthenticationRequiredFromDiscovery(publicResult);
  let credentials =
    options.credentials === undefined ? credentialsFromEnv() : options.credentials;
  if (credentials) {
    credentialsSource = 'env';
  }
  if (!credentials && authRequired && options.credentials !== null) {
    const resolved = await resolveCredentialsForAuthentication({ authenticationRequired: true });
    credentials = resolved.credentials;
    credentialsSource = resolved.source;
  }
  if (!credentials) {
    if (authRequired) {
      logWarn('Authentication required — credentials were not supplied');
    } else {
      logWarn('Authentication skipped — no authentication surface detected');
    }
    return { result: mergeDiscoveryResults(publicResult, null, publicResult.auth), credentialsSource };
  }

  logStep('Authentication (observed login form only)');
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  let authResult;
  try {
    authResult = await bootstrapDiscoverySession(browser, seedUrl, credentials);
  } finally {
    await browser.close();
  }

  if (!authResult.auth.succeeded || !authResult.storageState) {
    logWarn(`Authenticated discovery skipped — ${authResult.auth.reason}`);
    return { result: mergeDiscoveryResults(publicResult, null, authResult.auth), credentialsSource };
  }

  logStep('Login verification recorded — starting authenticated discovery');
  const landing = authResult.auth.afterUrl ?? authResult.resolvedSeed;
  const origin = targetOrigin(landing);
  if (origin) {
    const authConfig = resolveAuthConfig(loadConfig().auth);
    persistSessionWithBinding(
      outputs.sessionDir ?? authConfig.sessionDir,
      authConfig.sessionProfile,
      authResult.storageState,
      origin
    );
  }

  logStep('Authenticated discovery (session crawl from post-login landing)');
  const visited = publicResult.pages
    .filter((page) => page.access !== 'gated')
    .map((page) => {
      try {
        return normalizeUrl(page.url);
      } catch {
        return page.url;
      }
    });
  const authenticatedResult = await crawl(seedUrl, {
    ...options,
    crawlMode: 'authenticated-only',
    credentials,
    storageState: authResult.storageState,
    landingUrl: landing,
    initialVisited: visited,
  });

  const merged = mergeDiscoveryResults(publicResult, authenticatedResult, authResult.auth);
  logSuccess(
    `Merged discovery: ${merged.pages.length} unique page(s) ` +
      `(public pass ${publicResult.pages.length}, +${authenticatedResult.pages.length} authenticated-only visit(s))`
  );
  return { result: merged, credentialsSource };
}
