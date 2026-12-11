import fs from 'fs';
import path from 'path';
import { PATHS } from './lib/paths';
import { loadConfig } from './lib/load-config';
import { loadRuntimeEnv } from './lib/load-runtime-env';
import { logError, logStep, logSuccess, logWarn } from './lib/logger';
import { readJsonIfExists, writeJson } from './discovery/write-json';
import type { DiscoveryResult } from './discovery/types';
import { resolveDiscoverUrl } from './discovery/cli';
import { runPageDiscovery } from './discovery/run-discover';
import { renderSeoFindingsMarkdown, tallySeoFindings } from './seo/findings';
import { runProfessionalSeo, writeProfessionalSeoArtifacts } from './seo/engine';
import { dedupeSeoFindings } from './seo/dedupe-findings';
import type { SeoSuiteSummary } from './seo/types';
import { SEO_DISCLAIMER, SEO_LIMITATIONS } from './seo/types';

const SEO_DEFAULT_MAX_PAGES = 20;
const SEO_HARD_CAP = 50;

function seoMaxPages(configured: number | undefined, cliMax: number | undefined): number {
  const chosen = cliMax ?? configured ?? SEO_DEFAULT_MAX_PAGES;
  if (!Number.isFinite(chosen) || chosen < 1) return SEO_DEFAULT_MAX_PAGES;
  return Math.min(Math.floor(chosen), SEO_HARD_CAP);
}

function sameOrigin(left: string, right: string): boolean {
  try {
    return new URL(left).origin === new URL(right).origin;
  } catch {
    return false;
  }
}

function writeSummary(summary: SeoSuiteSummary): void {
  fs.mkdirSync(PATHS.reports.seo, { recursive: true });
  writeJson(path.join(PATHS.reports.seo, 'summary.json'), summary);
  writeJson(path.join(PATHS.reports.seo, 'results.json'), summary);
  fs.writeFileSync(path.join(PATHS.reports.seo, 'findings.md'), renderSeoFindingsMarkdown(summary), 'utf8');
}

async function ensureDiscovery(target: string, maxPages: number): Promise<DiscoveryResult | null> {
  const stored = readJsonIfExists<DiscoveryResult>(PATHS.discoveryFile);
  if (stored && sameOrigin(stored.seedUrl, target) && stored.pages.length > 0) {
    logStep(`Reusing discovery for ${stored.seedUrl} (${stored.pages.length} page(s))`);
    return stored;
  }
  logStep(`SEO discovery — bounded crawl of ${target} (max ${maxPages} pages)`);
  await runPageDiscovery(target, maxPages);
  return readJsonIfExists<DiscoveryResult>(PATHS.discoveryFile);
}

async function main(): Promise<void> {
  loadRuntimeEnv();
  logStep('SEO QA (technical — not a ranking audit)');
  logWarn(SEO_DISCLAIMER);
  fs.mkdirSync(PATHS.reports.seo, { recursive: true });

  const config = loadConfig();
  const cli = resolveDiscoverUrl(process.argv.slice(2));
  const maxPages = seoMaxPages(config.seo?.maxPages, cli.maxPages);

  if (config.seo?.enabled === false) {
    const summary: SeoSuiteSummary = {
      generatedAt: new Date().toISOString(),
      target: cli.url,
      passed: true,
      failCount: 0,
      passCount: 0,
      warningCount: 0,
      noteCount: 0,
      notTestedCount: 1,
      blockedCount: 0,
      pagesAnalyzed: 0,
      rawFindingCount: 1,
      uniqueFindingCount: 1,
      bySeverity: { critical: 0, high: 0, medium: 0, low: 0, info: 1 },
      findings: [
        {
          id: 'SEO-TECH-001',
          rule: 'seo-enabled',
          severity: 'info',
          status: 'NOT_TESTED',
          page: 'site-wide',
          detail: 'seo.enabled is false in qa.config.json.',
          expected: 'seo.enabled true to run technical SEO QA',
          actual: 'false',
        },
      ],
      disclaimer: SEO_DISCLAIMER,
      limitations: [...SEO_LIMITATIONS],
      overallStatus: 'NOT_TESTED',
      coveragePercent: null,
      criticalFailCount: 0,
      scoreNote: 'SEO was not executed.',
    };
    writeSummary(summary);
    logWarn('SEO QA NOT_TESTED — seo.enabled is false');
    return;
  }

  const discovery = await ensureDiscovery(cli.url, maxPages);
  if (!discovery) {
    const summary: SeoSuiteSummary = {
      generatedAt: new Date().toISOString(),
      target: cli.url,
      passed: false,
      failCount: 0,
      passCount: 0,
      warningCount: 0,
      noteCount: 0,
      notTestedCount: 0,
      blockedCount: 1,
      pagesAnalyzed: 0,
      rawFindingCount: 1,
      uniqueFindingCount: 1,
      bySeverity: { critical: 0, high: 0, medium: 1, low: 0, info: 0 },
      findings: [
        {
          id: 'SEO-TECH-001',
          rule: 'discovery',
          severity: 'medium',
          status: 'BLOCKED',
          page: cli.url,
          detail: 'Discovery did not produce a page inventory. This is not an SEO defect.',
          expected: 'reports/discovery/discovery.json',
          actual: 'absent',
        },
      ],
      disclaimer: SEO_DISCLAIMER,
      limitations: [...SEO_LIMITATIONS],
      overallStatus: 'BLOCKED',
      coveragePercent: null,
      criticalFailCount: 0,
    };
    writeSummary(summary);
    logError('SEO QA blocked — discovery did not produce pages');
    process.exit(1);
  }

  const result = await runProfessionalSeo({
    discovery,
    config,
    maxPages,
    executionId: process.env.QA_EXECUTION_ID,
  });
  writeProfessionalSeoArtifacts(result, PATHS.reports.seo);

  const { findings, rawFindingCount, uniqueFindingCount } = dedupeSeoFindings(result.findings);
  const counts = tallySeoFindings(findings);
  const summary: SeoSuiteSummary = {
    generatedAt: result.generatedAt,
    target: result.target,
    passed: result.passed,
    failCount: counts.failCount,
    passCount: counts.passCount,
    warningCount: counts.warningCount,
    noteCount: counts.noteCount,
    notTestedCount: counts.notTestedCount,
    blockedCount: counts.blockedCount,
    pagesAnalyzed: result.pagesAnalyzed,
    rawFindingCount,
    uniqueFindingCount,
    bySeverity: counts.bySeverity,
    findings,
    disclaimer: result.disclaimer,
    limitations: result.limitations,
    coveragePercent: result.coverage.percent,
    criticalFailCount: result.criticalFailCount,
    overallStatus: result.overallStatus,
    scoreNote: result.scoreNote,
  };
  writeSummary(summary);

  logStep(
    `Status ${result.overallStatus} · PASS ${counts.passCount} · FAIL ${counts.failCount} · WARNING ${counts.warningCount} · NOTE ${counts.noteCount} · NOT_TESTED ${counts.notTestedCount} · BLOCKED ${counts.blockedCount} · coverage ${result.coverage.percent ?? 'UNKNOWN'}%`
  );
  logStep(result.scoreNote);

  if (counts.failCount > 0 || result.overallStatus === 'FAIL') {
    logError(`${counts.failCount} SEO FAIL finding(s) — see reports/seo/`);
    process.exit(1);
  }
  if (result.overallStatus === 'BLOCKED' || (counts.blockedCount > 0 && counts.passCount === 0)) {
    logError('SEO QA blocked — blocked checks were not marked PASS. See reports/seo/');
    process.exit(1);
  }
  logSuccess(`SEO QA completed — status ${result.overallStatus}. Not a ranking audit.`);
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
