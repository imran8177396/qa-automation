import fs from 'fs';
import path from 'path';
import { chromium, type Page } from '@playwright/test';
import { parseRobotsDocument } from '../core/robots';
import { readJsonIfExists, writeJson } from '../discovery/write-json';
import type { DiscoveryResult } from '../discovery/types';
import { PATHS } from '../lib/paths';
import { mapLimit } from '../lib/map-limit';
import { headerValue } from '../security/probe';
import { readBrowserTimings } from '../performance/ui-timing';
import type { QaConfig } from '../types';
import { assembleProfessionalSeo } from './assemble';
import type { ProfessionalPage, SitemapProbe, VariantProbe } from './cases';
import { defaultSeoProbe, SEO_PROBE_CONCURRENCY, type SeoProbe } from './http';
import { isSeoSkippedPage } from './analyze-seo';
import type { ProfessionalSeoResult } from './professional-types';
import { extractSeoSignals, headExcerpt, relevantHeaders } from './signals';
import { looksLikeRobotsTxt, sitemapUrlsFromRobots } from './robots';
import { defaultSitemapUrl, looksLikeSitemapXml } from './sitemap';
import { resolveHref, sameOrigin } from '../lib/html-snapshot';

const SITEMAP_CAP = 3;
const VARIANT_CAP = 4;

function sitemapLocs(body: string, origin: string): string[] {
  const locs: string[] = [];
  const re = /<loc>\s*([^<]+)\s*<\/loc>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(body)) !== null && locs.length < 500) {
    const resolved = resolveHref(origin, match[1].trim());
    if (resolved) locs.push(resolved);
  }
  return locs;
}

function variantUrls(seed: string): VariantProbe[] {
  let parsed: URL;
  try {
    parsed = new URL(seed);
  } catch {
    return [];
  }
  const candidates: Array<{ label: string; url: string }> = [];
  const http = new URL(parsed.href);
  http.protocol = 'http:';
  if (http.href !== parsed.href) candidates.push({ label: 'http', url: http.href });
  const bare = parsed.hostname.replace(/^www\./i, '');
  const www = new URL(parsed.href);
  www.hostname = parsed.hostname.toLowerCase().startsWith('www.') ? bare : `www.${bare}`;
  if (www.href !== parsed.href) candidates.push({ label: 'www-host', url: www.href });
  const slash = new URL(parsed.href);
  if (slash.pathname.length > 1 && slash.pathname.endsWith('/')) slash.pathname = slash.pathname.replace(/\/+$/, '');
  else if (!slash.pathname.endsWith('/')) slash.pathname = `${slash.pathname}/`;
  if (slash.href !== parsed.href) candidates.push({ label: 'trailing-slash', url: slash.href });
  return candidates.slice(0, VARIANT_CAP).map((row) => ({ ...row, status: null, location: null }));
}

function executionIdFromEnv(): string {
  return process.env.QA_EXECUTION_ID?.trim() || `seo-${new Date().toISOString()}`;
}

async function measureInBrowser(page: Page, url: string, mobile: boolean): Promise<{
  html: string;
  lcpMs: number | null;
  cls: number | null;
  overflow: boolean | null;
  error?: string;
}> {
  try {
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    let lcpMs: number | null = null;
    let cls: number | null = null;
    let timingError: string | undefined;
    try {
      const timings = await readBrowserTimings(page);
      lcpMs = timings.lcpMs;
      cls = timings.cls;
    } catch (error) {
      timingError = error instanceof Error ? error.message : String(error);
      try {
        const fallback = (await page.evaluate(`(() => {
          const lcp = performance.getEntriesByType('largest-contentful-paint');
          const shifts = performance.getEntriesByType('layout-shift');
          const last = lcp.length ? lcp[lcp.length - 1].startTime : null;
          let clsTotal = 0;
          for (const entry of shifts) clsTotal += typeof entry.value === 'number' ? entry.value : 0;
          return { lcpMs: last, cls: shifts.length ? clsTotal : null };
        })()`)) as { lcpMs: number | null; cls: number | null };
        lcpMs = typeof fallback.lcpMs === 'number' ? fallback.lcpMs : null;
        cls = typeof fallback.cls === 'number' ? fallback.cls : null;
        timingError = undefined;
      } catch (inner) {
        timingError = inner instanceof Error ? inner.message : timingError;
      }
    }
    const html = await page.content();
    let overflow: boolean | null = null;
    try {
      overflow = (await page.evaluate(
        'document.documentElement.scrollWidth > document.documentElement.clientWidth + 2'
      )) as boolean;
    } catch {
      overflow = null;
    }
    return { html, lcpMs, cls, overflow, error: timingError };
  } catch (error) {
    return {
      html: '',
      lcpMs: null,
      cls: null,
      overflow: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function readMetric(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readCorrelations(): ProfessionalBuildInputCorrelations {
  const accessibility = readJsonIfExists<{ failCount?: number; passed?: boolean }>(
    path.join(PATHS.reports.accessibility, 'summary.json')
  );
  const content = readJsonIfExists<{ failCount?: number; passed?: boolean }>(path.join(PATHS.reports.content, 'summary.json'));
  const performance = readJsonIfExists<{ status?: string }>(path.join(PATHS.reports.performance, 'stage.json'));
  return {
    accessibility: {
      available: Boolean(accessibility),
      path: 'reports/accessibility/summary.json',
      status: accessibility ? (accessibility.passed === false ? 'FAIL' : 'RECORDED') : null,
      failCount: accessibility?.failCount ?? null,
    },
    content: {
      available: Boolean(content),
      path: 'reports/content/summary.json',
      status: content ? (content.passed === false ? 'FAIL' : 'RECORDED') : null,
      failCount: content?.failCount ?? null,
    },
    performance: {
      available: Boolean(performance),
      path: 'reports/performance/stage.json',
      status: performance?.status ?? null,
    },
  };
}

interface ProfessionalBuildInputCorrelations {
  accessibility: { available: boolean; path: string; status: string | null; failCount: number | null };
  content: { available: boolean; path: string; status: string | null; failCount: number | null };
  performance: { available: boolean; path: string; status: string | null };
}

export async function runProfessionalSeo(options: {
  discovery: DiscoveryResult;
  config: QaConfig;
  executionId?: string;
  maxPages: number;
  probe?: SeoProbe;
  skipBrowser?: boolean;
}): Promise<ProfessionalSeoResult> {
  const probe = options.probe ?? defaultSeoProbe;
  const generatedAt = new Date().toISOString();
  const executionId = options.executionId ?? executionIdFromEnv();
  const selected = options.discovery.pages
    .filter((page) => !isSeoSkippedPage(page))
    .slice(0, options.maxPages);

  const htmlRows = await mapLimit(selected, SEO_PROBE_CONCURRENCY, async (page) => {
    const result = await probe.get(page.url, { redirect: 'follow', maxBodyBytes: 256 * 1024 });
    return { page, result };
  });

  let origin = options.discovery.seedUrl;
  try {
    origin = new URL(options.discovery.seedUrl).origin;
  } catch {
    origin = options.discovery.seedUrl;
  }

  const robotsUrl = `${origin.replace(/\/$/, '')}/robots.txt`;
  const robotsProbe = await probe.get(robotsUrl, { redirect: 'manual', maxBodyBytes: 64 * 1024 });
  const robotsContentType = headerValue(robotsProbe.headers, 'content-type') ?? '';
  const robotsDocument =
    robotsProbe.status != null && robotsProbe.status < 300 && looksLikeRobotsTxt(robotsProbe.body, robotsContentType);
  const robotsAbsent = robotsProbe.status === 404;
  const robotsKnown = robotsDocument || robotsAbsent;
  const robotsRules = robotsDocument ? parseRobotsDocument(robotsProbe.body) : robotsAbsent ? { disallow: [], allow: [] } : null;

  const sitemapTargets: Array<{ url: string; source: 'well-known' | 'robots' }> = [];
  try {
    sitemapTargets.push({ url: defaultSitemapUrl(origin), source: 'well-known' });
  } catch {
    /* origin was not a URL */
  }
  if (robotsKnown) {
    for (const listed of sitemapUrlsFromRobots(robotsProbe.body)) {
      const resolved = resolveHref(origin, listed);
      if (!resolved || !sameOrigin(resolved, origin)) continue;
      if (sitemapTargets.some((row) => row.url === resolved)) continue;
      sitemapTargets.push({ url: resolved, source: 'robots' });
    }
  }

  const sitemaps: SitemapProbe[] = [];
  const locs: string[] = [];
  for (const target of sitemapTargets.slice(0, SITEMAP_CAP)) {
    const result = await probe.get(target.url, { redirect: 'manual', maxBodyBytes: 128 * 1024 });
    const contentType = headerValue(result.headers, 'content-type') ?? '';
    sitemaps.push({
      url: target.url,
      source: target.source,
      status: result.status,
      body: result.body,
      error: result.error,
      contentType,
    });
    if (result.status != null && result.status < 300 && looksLikeSitemapXml(result.body, contentType)) {
      locs.push(...sitemapLocs(result.body, origin));
    }
  }

  const inbound = new Map<string, number>();
  for (const page of selected) {
    for (const link of page.outboundLinks ?? []) {
      try {
        const resolved = new URL(link.href, page.url);
        resolved.hash = '';
        inbound.set(resolved.href, (inbound.get(resolved.href) ?? 0) + 1);
      } catch {
        /* skip */
      }
    }
  }

  const pages: ProfessionalPage[] = htmlRows.map(({ page, result }) => {
    const headers = relevantHeaders(result.headers);
    const initial =
      result.status != null && result.status < 400 && result.body
        ? extractSeoSignals(result.body, 'initial-html', page.url)
        : null;
    return {
      url: page.url,
      finalUrl: page.finalUrl ?? result.finalUrl ?? null,
      status: result.error ? null : (result.status ?? page.status),
      error: result.error ?? page.error,
      headers,
      htmlExcerpt: result.body ? headExcerpt(result.body) : null,
      initial,
      rendered: null,
      inbound: inbound.get(page.url) ?? 0,
      lcpMs: null,
      cls: null,
      mobileOverflow: null,
      screenshot: null,
      browserError: null,
    };
  });

  const seed = pages[0];
  if (seed && !options.skipBrowser) {
    const shotDir = path.join(PATHS.reports.seo, 'evidence');
    fs.mkdirSync(shotDir, { recursive: true });
    const shotPath = path.join(shotDir, 'homepage.png');
    try {
      const browser = await chromium.launch();
      try {
        const desktop = await browser.newContext();
        const desktopPage = await desktop.newPage();
        const measured = await measureInBrowser(desktopPage, seed.url, false);
        if (measured.html) {
          seed.rendered = extractSeoSignals(measured.html, 'rendered-dom', seed.url);
          seed.lcpMs = measured.lcpMs;
          seed.cls = measured.cls;
        }
        if (measured.error) seed.browserError = measured.error;
        try {
          await desktopPage.screenshot({ path: shotPath, fullPage: false });
          seed.screenshot = 'reports/seo/evidence/homepage.png';
        } catch {
          /* screenshot is optional evidence */
        }
        await desktop.close();

        const mobile = await browser.newContext();
        const mobilePage = await mobile.newPage();
        const mobileMeasured = await measureInBrowser(mobilePage, seed.url, true);
        seed.mobileOverflow = mobileMeasured.overflow;
        if (mobileMeasured.error && !seed.browserError) seed.browserError = mobileMeasured.error;
        await mobile.close();
      } finally {
        await browser.close();
      }
    } catch (error) {
      seed.browserError = error instanceof Error ? error.message : String(error);
    }
  }

  const variants = variantUrls(seed?.url ?? options.discovery.seedUrl);
  for (const variant of variants) {
    const result = await probe.get(variant.url, { redirect: 'manual', maxBodyBytes: 1024 });
    variant.status = result.status;
    variant.location = headerValue(result.headers, 'location') ?? null;
    variant.error = result.error;
  }

  const lighthouseRaw = readJsonIfExists<{ pages?: Array<Record<string, unknown>> }>(PATHS.lighthouseSummary);
  const lighthousePage = lighthouseRaw?.pages?.find((page) => readMetric(page.lcpMs) != null || readMetric(page.cls) != null);
  const uiRaw = readJsonIfExists<{ measurement?: { lcpMs?: number | null; cls?: number | null } }>(PATHS.uiPerformanceSummary);

  const htmlSitemapFound = pages.some((page) => page.initial?.looksLikeHtmlSitemap || page.rendered?.looksLikeHtmlSitemap);
  const paginationDiscovered = pages.some(
    (page) => page.initial?.paginationNext || page.initial?.paginationPrev || page.rendered?.paginationNext || page.rendered?.paginationPrev
  );

  return assembleProfessionalSeo({
    target: options.discovery.seedUrl,
    executionId,
    generatedAt,
    maxPages: options.maxPages,
    pages,
    truncated: options.discovery.truncated || options.discovery.pages.length > options.maxPages,
    robots: {
      url: robotsUrl,
      status: robotsProbe.status,
      body: robotsProbe.body,
      error: robotsProbe.error,
      contentType: robotsContentType,
    },
    robotsRules,
    robotsKnown,
    sitemaps,
    sitemapLocs: locs,
    variants,
    internationalConfigured: options.config.seo?.international === true,
    lighthouse: lighthousePage
      ? {
          lcpMs: readMetric(lighthousePage.lcpMs),
          cls: readMetric(lighthousePage.cls),
          inpMs: readMetric(lighthousePage.inpMs),
          source: 'reports/lighthouse/summary.json',
        }
      : null,
    performanceUi: uiRaw?.measurement
      ? {
          lcpMs: readMetric(uiRaw.measurement.lcpMs),
          cls: readMetric(uiRaw.measurement.cls),
          source: 'reports/performance/summary.json',
        }
      : null,
    correlations: readCorrelations(),
    htmlSitemapFound,
    paginationDiscovered,
  });
}

export function writeProfessionalSeoArtifacts(result: ProfessionalSeoResult, directory: string): void {
  fs.mkdirSync(directory, { recursive: true });
  const evidenceDir = path.join(directory, 'evidence');
  fs.mkdirSync(evidenceDir, { recursive: true });
  writeJson(path.join(directory, 'engine.json'), result);
  writeJson(path.join(directory, 'inventory.json'), { generatedAt: result.generatedAt, urls: result.inventory });
  writeJson(path.join(directory, 'cases.json'), { generatedAt: result.generatedAt, cases: result.cases });
  writeJson(path.join(directory, 'scores.json'), {
    generatedAt: result.generatedAt,
    scoreNote: result.scoreNote,
    categories: result.scores,
  });
  writeJson(path.join(directory, 'coverage.json'), { generatedAt: result.generatedAt, ...result.coverage });
  writeJson(path.join(directory, 'report-sections.json'), {
    generatedAt: result.generatedAt,
    executionId: result.executionId,
    subsections: result.subsections,
    limitations: result.limitations,
    coveragePercent: result.coverage.percent,
    criticalFailCount: result.criticalFailCount,
    scoreNote: result.scoreNote,
  });
  writeJson(path.join(evidenceDir, 'index.json'), {
    generatedAt: result.generatedAt,
    executionId: result.executionId,
    records: result.evidence.map((row) => row.evidenceId),
  });
  for (const record of result.evidence) {
    writeJson(path.join(evidenceDir, `${record.evidenceId}.json`), record);
  }
}
