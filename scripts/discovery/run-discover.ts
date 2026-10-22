import fs from 'fs';
import { chromium } from '@playwright/test';
import { loadConfig } from '../lib/load-config';
import { loadRuntimeEnv } from '../lib/load-runtime-env';
import { PATHS } from '../lib/paths';
import { resolveDiscoveryConfig } from '../core/scope';
import { redactSecrets, resolveSafetyConfig } from '../core/safety-policy';
import { runPhasedDiscovery } from './discovery-pipeline';
import {
  buildAuthenticationOrchestration,
  formatAuthenticationOrchestrationBanner,
  writeAuthenticationOrchestration,
} from '../orchestrator/authentication-integration';
import { buildPageMap, type PageMap } from './page-map';
import { attachApiObserver, buildApiInventory, type ApiCallRecord, type ApiInventory } from './api-observe';
import { buildUiInventory, scanPageUi, type UiElementRecord, type UiInventory } from './ui-scan';
import { inferWorkflows, type WorkflowInventory } from './workflows';
import {
  apiCallsToInventoryInputs,
  buildDiscoveryInventory,
  type DiscoveryInventory,
} from './inventory';
import { toGenerationInventory } from './generation-contract';
import { attachElementsToScreens, buildScreenInventory } from './screens';
import { readJsonIfExists, writeJson } from './write-json';
import { logStep, logSuccess, logWarn } from '../lib/logger';
import { analyzeSeo, isSeoSkippedPage } from '../seo/analyze-seo';
import { discoveryCredentials } from './credentials';
import { sanitizeDiscoveryForPersistence } from '../auth/sanitize-persistence';
import { tryDiscoveryLogin, type AuthAttempt } from './auth-session';
import type { InventoryAuthenticationScope } from './authentication-scope';
import type { PageMapEntry } from './page-map';

export interface DiscoverResult {
  pageMap: PageMap;
  ui: UiInventory;
  api: ApiInventory;
  workflows: WorkflowInventory;
  discoveryInventory: DiscoveryInventory;
}

export interface PageDiscoveryOutput {
  pageMap: PageMap;
  auth?: AuthAttempt;
}

function testIdAttributes(): string[] {
  const configured = loadConfig().playwright?.testIdAttribute;
  const attrs = ['data-testid', 'data-test'];
  if (configured && !attrs.includes(configured)) attrs.unshift(configured);
  return [...new Set(attrs)];
}

export async function runPageDiscovery(url: string, maxPages?: number): Promise<PageMap> {
  const { pageMap } = await runPageDiscoveryWithAuth(url, maxPages);
  return pageMap;
}

export async function runPageDiscoveryWithAuth(url: string, maxPages?: number): Promise<PageDiscoveryOutput> {
  loadRuntimeEnv();
  const config = loadConfig();
  const safety = resolveSafetyConfig(config.safety);
  const envCredentials = discoveryCredentials();
  const options = resolveDiscoveryConfig({ ...config.discovery, maxPages: maxPages ?? config.discovery?.maxPages });

  logStep('Discovering pages / routes / navigation');
  if (envCredentials) {
    logStep('QA_USERNAME/QA_PASSWORD present — will use an observed login form only (no invented catalog)');
  } else {
    logWarn('QA_USERNAME/QA_PASSWORD not set — interactive prompt may run locally when auth is required');
  }

  const phased = await runPhasedDiscovery(url, {
    ...options,
    safety,
    credentials: envCredentials ?? undefined,
  });
  const discovery = phased.result;
  fs.mkdirSync(PATHS.reports.discovery, { recursive: true });
  writeJson(PATHS.discoveryFile, sanitizeDiscoveryForPersistence(discovery));
  const authOrchestration = buildAuthenticationOrchestration({
    discovery,
    credentialsSource: phased.credentialsSource,
    auth: discovery.auth,
  });
  writeAuthenticationOrchestration(authOrchestration);
  logSuccess(formatAuthenticationOrchestrationBanner(authOrchestration));
  if (discovery.authenticationDiscovery && discovery.authenticationDiscovery.length > 0) {
    writeJson(PATHS.authenticationDiscoveryFile, {
      generatedAt: discovery.crawledAt,
      seedUrl: discovery.seedUrl,
      pages: discovery.authenticationDiscovery,
    });
  }
  const seoEligible = discovery.pages.filter((page) => !isSeoSkippedPage(page));
  const seoAnalysis = {
    analyzedAt: discovery.crawledAt,
    pagesAnalyzed: seoEligible.length,
    findings: analyzeSeo(discovery),
  };
  writeJson(PATHS.seoFile, seoAnalysis);
  const pageMap = buildPageMap(discovery);
  writeJson(PATHS.pageMapFile, pageMap);
  logSuccess(
    `Discovery: ${discovery.pagesDiscoveredUnique} unique page(s) (${discovery.pagesDiscoveredRaw} raw) → ${PATHS.discoveryFile}`
  );
  logSuccess(`Page map: ${pageMap.pages.length} page(s), ${pageMap.routes.length} route(s) → ${PATHS.pageMapFile}`);
  if (discovery.auth) {
    const state = discovery.auth.succeeded ? 'authenticated' : 'unauthenticated / gated';
    logSuccess(`Auth session: ${state} — ${redactSecrets(discovery.auth.reason)}`);
  }
  return { pageMap, auth: discovery.auth };
}

function pageScanScope(pageInfo: PageMapEntry): InventoryAuthenticationScope {
  return pageInfo.authentication ?? 'UNKNOWN';
}

function shouldScanInPublicContext(pageInfo: PageMapEntry): boolean {
  if (pageInfo.access === 'gated') return false;
  return pageScanScope(pageInfo) !== 'AUTHENTICATED';
}

function shouldScanInAuthenticatedContext(pageInfo: PageMapEntry, auth?: AuthAttempt): boolean {
  if (!auth?.succeeded) return false;
  if (pageInfo.access === 'gated') return true;
  return pageScanScope(pageInfo) === 'AUTHENTICATED';
}

function isRunnablePage(pageInfo: PageMapEntry): boolean {
  if (pageInfo.error || pageInfo.status === null || pageInfo.status >= 400) return false;
  return true;
}

async function scanPagesWithContext(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  pages: PageMapEntry[],
  scope: InventoryAuthenticationScope,
  ids: string[],
  calls: ApiCallRecord[],
  loginFirst: boolean,
  seedUrl: string,
  credentials: ReturnType<typeof discoveryCredentials>
): Promise<{ elements: UiElementRecord[]; pagesScanned: number }> {
  const elements: UiElementRecord[] = [];
  let pagesScanned = 0;
  const context = await browser.newContext();
  try {
    if (loginFirst && credentials) {
      const bootstrap = await context.newPage();
      try {
        await bootstrap.goto(seedUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await tryDiscoveryLogin(bootstrap, credentials);
      } finally {
        await bootstrap.close();
      }
    }

    for (const pageInfo of pages) {
      if (!isRunnablePage(pageInfo)) {
        logWarn(`UI/API scan skipped for ${pageInfo.url} (status ${pageInfo.status ?? 'n/a'})`);
        continue;
      }

      const page = await context.newPage();
      const detach = attachApiObserver(page, pageInfo.url, calls);
      try {
        await page.goto(pageInfo.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        const pageElements = await scanPageUi(page, pageInfo.url, {
          testIdAttributes: ids,
          authentication: scope,
        });
        elements.push(...pageElements);
        pagesScanned += 1;
      } catch (error) {
        logWarn(`UI/API scan failed for ${pageInfo.url}: ${String(error)}`);
      } finally {
        detach();
        await page.close();
      }
    }
  } finally {
    await context.close();
  }
  return { elements, pagesScanned };
}

export async function runUiAndApiDiscovery(
  pageMap: PageMap,
  auth?: AuthAttempt
): Promise<{ ui: UiInventory; api: ApiInventory }> {
  loadRuntimeEnv();
  const credentials = discoveryCredentials();
  const browser = await chromium.launch();
  const elements: UiElementRecord[] = [];
  const calls: ApiCallRecord[] = [];
  let pagesScanned = 0;
  const ids = testIdAttributes();

  const publicPages = pageMap.pages.filter(shouldScanInPublicContext);
  const authedPages = pageMap.pages.filter((page) => shouldScanInAuthenticatedContext(page, auth));

  try {
    if (publicPages.length > 0) {
      const publicScan = await scanPagesWithContext(
        browser,
        publicPages,
        'PUBLIC',
        ids,
        calls,
        false,
        pageMap.seedUrl,
        credentials
      );
      elements.push(...publicScan.elements);
      pagesScanned += publicScan.pagesScanned;
    }

    if (authedPages.length > 0) {
      const authedScan = await scanPagesWithContext(
        browser,
        authedPages,
        'AUTHENTICATED',
        ids,
        calls,
        true,
        pageMap.seedUrl,
        credentials
      );
      elements.push(...authedScan.elements);
      pagesScanned += authedScan.pagesScanned;
    }

    for (const pageInfo of pageMap.pages) {
      if (pageInfo.access === 'gated' && !auth?.succeeded) {
        logWarn(`UI/API scan skipped for ${pageInfo.url} (behind authentication — not invented)`);
      }
    }
  } finally {
    await browser.close();
  }

  const ui = buildUiInventory(pageMap.seedUrl, pagesScanned, elements);
  const api = buildApiInventory(pageMap.seedUrl, pagesScanned, calls);
  writeJson(PATHS.uiInventoryFile, ui);
  writeJson(PATHS.apiInventoryFile, api);
  logSuccess(`UI inventory: ${ui.elements.length} element(s) on ${pagesScanned} page(s)`);
  logSuccess(`API inventory: ${api.calls.length} observed xhr/fetch/websocket call(s)`);
  return { ui, api };
}

export async function loadOrDiscoverPageMap(url: string, maxPages?: number): Promise<PageDiscoveryOutput> {
  const existing = readJsonIfExists<PageMap>(PATHS.pageMapFile);
  if (existing) return { pageMap: existing, auth: existing.auth };
  logWarn('page-map.json not found — running page discovery first');
  return runPageDiscoveryWithAuth(url, maxPages);
}

export async function runFullDiscovery(url: string, maxPages?: number): Promise<DiscoverResult> {
  const { pageMap, auth } = await runPageDiscoveryWithAuth(url, maxPages);

  logStep('Discovering UI and observing network');
  const { ui, api } = await runUiAndApiDiscovery(pageMap, auth);

  logStep('Inferring workflows from evidence only');
  const workflows = inferWorkflows(pageMap, ui.elements, api, auth);
  writeJson(PATHS.workflowInventoryFile, workflows);
  logSuccess(`Workflow inventory: ${workflows.workflows.length} evidence-based workflow(s)`);

  const screenInventory = buildScreenInventory({
    pageMap,
    ui,
    auth: auth ?? pageMap.auth,
    session: { established: Boolean(auth?.succeeded ?? pageMap.auth?.succeeded) },
  });
  pageMap.screens = screenInventory.screens;
  pageMap.unresolvedChannels = screenInventory.unresolvedChannels;
  pageMap.authenticatedCoverage = screenInventory.authenticatedCoverage;
  writeJson(PATHS.pageMapFile, pageMap);
  logSuccess(
    `Screen inventory: ${screenInventory.screens.length} screen(s), ${screenInventory.unresolvedChannels.length} unresolved channel(s)`
  );

  const uiWithScreens = attachElementsToScreens(ui, screenInventory.screens);
  writeJson(PATHS.uiInventoryFile, uiWithScreens);
  logSuccess(
    `UI screen elements: ${uiWithScreens.screenElements?.length ?? 0} screen group(s) attached → ${PATHS.uiInventoryFile}`
  );

  const discoveryInventory = buildDiscoveryInventory({
    pages: pageMap.pages.map((page) => ({
      url: page.url,
      title: page.title,
      route: page.route,
      source: 'crawl',
      authDiscovery: page.authDiscovery,
      authentication: page.authentication,
    })),
    uiElements: uiWithScreens.elements,
    apiRequests: apiCallsToInventoryInputs(api.calls),
    auth: auth ?? pageMap.auth,
    screens: screenInventory.screens,
    inventories: screenInventory.inventories,
    unresolvedChannels: screenInventory.unresolvedChannels,
    authenticatedCoverage: screenInventory.authenticatedCoverage,
  });
  writeJson(PATHS.discoveryInventoryFile, discoveryInventory);
  logSuccess(`Discovery inventory: ten-category normalized inventory → ${PATHS.discoveryInventoryFile}`);

  const generationInventory = toGenerationInventory(screenInventory.inventories);
  writeJson(PATHS.generationInventoryFile, generationInventory);
  logSuccess(
    `Generation inventory: ${generationInventory.screens.length} screen(s) → ${PATHS.generationInventoryFile}`
  );

  return { pageMap, ui: uiWithScreens, api, workflows, discoveryInventory };
}
