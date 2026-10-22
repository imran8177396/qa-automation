import path from 'path';
import type { DiscoveryResult } from '../discovery/types';
import type { PageMap } from '../discovery/page-map';
import type { UiInventory } from '../discovery/ui-scan';
import { PATHS } from '../lib/paths';
import type { IntelligenceArtifacts } from './load-artifacts';
import { INTELLIGENCE_ARTIFACT_PATHS } from './load-artifacts';
import type {
  AuditGap,
  IntelligenceArtifactRef,
  IntelligenceAudit,
  IntelligenceAuditCounts,
} from './types';

function rel(filePath: string): string {
  return path.relative(PATHS.root, filePath).replace(/\\/g, '/');
}

function seedFrom(artifacts: IntelligenceArtifacts): string | null {
  return artifacts.pageMap?.seedUrl ?? artifacts.discovery?.seedUrl ?? artifacts.uiInventory?.seedUrl ?? null;
}

function pagesOf(artifacts: IntelligenceArtifacts): Array<{
  url: string;
  title: string;
  status: number | null;
  ok: boolean;
  access?: string;
  error?: string;
  formCount?: number;
}> {
  if (artifacts.pageMap?.pages.length) {
    return artifacts.pageMap.pages.map((page) => ({
      url: page.url,
      title: page.title,
      status: page.status,
      ok: page.ok,
      access: page.access,
      error: page.error,
    }));
  }
  if (artifacts.discovery?.pages.length) {
    return artifacts.discovery.pages.map((page) => ({
      url: page.url,
      title: page.title,
      status: page.status,
      ok: page.ok,
      access: page.access,
      error: page.error,
      formCount: page.formCount,
    }));
  }
  return [];
}

function formCountOf(discovery: DiscoveryResult | null, ui: UiInventory | null): number {
  if (discovery) {
    return discovery.pages.reduce((sum, page) => sum + (page.formCount ?? 0), 0);
  }
  if (!ui) return 0;
  const formLike = new Set([
    'input',
    'textarea',
    'select',
    'checkbox',
    'radio',
    'toggle',
    'search',
    'file-upload',
    'form',
  ]);
  return ui.elements.filter((el) => formLike.has(el.elementType)).length;
}

function linkCountOf(discovery: DiscoveryResult | null, ui: UiInventory | null, pageMap: PageMap | null): number {
  if (discovery) {
    return discovery.pages.reduce((sum, page) => sum + (page.linkCount ?? 0), 0);
  }
  if (pageMap) return pageMap.navigation.length;
  if (!ui) return 0;
  return ui.elements.filter((el) => el.elementType === 'link').length;
}

function emptyCounts(): IntelligenceAuditCounts {
  return {
    pages: 0,
    routes: 0,
    elements: 0,
    forms: 0,
    links: 0,
    gatedPages: 0,
    errorPages: 0,
    skippedByScope: 0,
    truncated: false,
  };
}

/**
 * Stage 1 — Audit.
 * Counts and gaps come only from loaded artifacts. Nothing is invented.
 */
export function auditIntelligence(
  artifacts: IntelligenceArtifacts,
  generatedAt: string = new Date().toISOString()
): IntelligenceAudit {
  const artifactRows: IntelligenceArtifactRef[] = [
    {
      id: 'discovery',
      path: rel(INTELLIGENCE_ARTIFACT_PATHS.discovery),
      presence: artifacts.discovery ? 'present' : 'missing',
    },
    {
      id: 'page-map',
      path: rel(INTELLIGENCE_ARTIFACT_PATHS.pageMap),
      presence: artifacts.pageMap ? 'present' : 'missing',
    },
    {
      id: 'ui-inventory',
      path: rel(INTELLIGENCE_ARTIFACT_PATHS.uiInventory),
      presence: artifacts.uiInventory ? 'present' : 'missing',
    },
    {
      id: 'inventory',
      path: rel(INTELLIGENCE_ARTIFACT_PATHS.inventory),
      presence: artifacts.inventory ? 'present' : 'missing',
    },
    {
      id: 'planned-checks',
      path: rel(INTELLIGENCE_ARTIFACT_PATHS.plannedChecks),
      presence: artifacts.plannedChecks ? 'present' : 'missing',
    },
  ];

  const present = artifactRows.filter((row) => row.presence === 'present').length;
  const pages = pagesOf(artifacts);
  const gaps: AuditGap[] = [];

  if (present === 0) {
    gaps.push({
      id: 'audit-no-artifacts',
      status: 'REQUIRES_CONFIGURATION',
      detail: 'No discovery artifacts were found. Run npm run discover -- <url> first.',
    });
    return {
      generatedAt,
      seedUrl: null,
      completeness: 'MISSING',
      completenessReason: 'Discovery artifacts are missing — audit cannot invent a website map.',
      artifacts: artifactRows,
      counts: emptyCounts(),
      gaps,
    };
  }

  if (!artifacts.pageMap) {
    gaps.push({
      id: 'audit-missing-page-map',
      status: artifacts.discovery ? 'PARTIAL' : 'REQUIRES_CONFIGURATION',
      detail: artifacts.discovery
        ? 'page-map.json is missing; page list fell back to discovery.json.'
        : 'page-map.json is missing and discovery.json is also missing.',
    });
  }
  if (!artifacts.uiInventory) {
    gaps.push({
      id: 'audit-missing-ui-inventory',
      status: 'PARTIAL',
      detail: 'ui-inventory.json is missing. Element counts use inventory.json when present, otherwise 0.',
    });
  }
  if (!artifacts.discovery) {
    gaps.push({
      id: 'audit-missing-discovery',
      status: 'PARTIAL',
      detail: 'discovery.json is missing. Form and console-error counts are limited to the page map / UI inventory.',
    });
  }

  const truncated = artifacts.pageMap?.truncated ?? artifacts.discovery?.truncated ?? false;
  if (truncated) {
    gaps.push({
      id: 'audit-truncated-crawl',
      status: 'PARTIAL',
      detail: 'The crawl was truncated by page or depth limits. The audit covers only crawled pages.',
    });
  }

  for (const page of pages) {
    if (!page.title?.trim()) {
      gaps.push({
        id: `audit-missing-title:${page.url}`,
        status: 'RECORDED',
        detail: 'Discovered page has an empty title.',
        target: page.url,
      });
    }
    if (page.error) {
      gaps.push({
        id: `audit-page-error:${page.url}`,
        status: 'RECORDED',
        detail: page.error,
        target: page.url,
      });
    }
    if (page.access === 'gated') {
      gaps.push({
        id: `audit-gated:${page.url}`,
        status: 'BLOCKED',
        detail: 'Page is gated. Authenticated discovery needs a session; this audit does not invent credentials.',
        target: page.url,
      });
    }
  }

  if (artifacts.uiInventory) {
    for (const el of artifacts.uiInventory.elements) {
      if (!el.locator && el.locatorStable === false) {
        gaps.push({
          id: `audit-unstable-locator:${el.page}:${el.elementId}`,
          status: 'REQUIRES_CONFIGURATION',
          detail: el.locatorReason ?? 'Element locator is missing or unstable.',
          target: el.page,
        });
      }
    }
  }

  const elementCount =
    artifacts.uiInventory?.elements.length ?? artifacts.inventory?.elements.length ?? 0;
  const gatedPages = pages.filter((page) => page.access === 'gated').length;
  const errorPages = pages.filter(
    (page) => page.access === 'error' || Boolean(page.error) || (page.status !== null && page.status >= 400)
  ).length;

  const counts: IntelligenceAuditCounts = {
    pages: pages.length,
    routes: artifacts.pageMap?.routes.length ?? pages.length,
    elements: elementCount,
    forms: formCountOf(artifacts.discovery, artifacts.uiInventory),
    links: linkCountOf(artifacts.discovery, artifacts.uiInventory, artifacts.pageMap),
    gatedPages,
    errorPages,
    skippedByScope:
      artifacts.pageMap?.skippedByScope.length ?? artifacts.discovery?.skippedByScope.length ?? 0,
    truncated,
  };

  const requiredPresent = Boolean(artifacts.pageMap || artifacts.discovery);
  const completeness = !requiredPresent
    ? 'MISSING'
    : gaps.some((gap) => gap.status === 'PARTIAL' || gap.status === 'REQUIRES_CONFIGURATION' || truncated)
      ? 'PARTIAL'
      : 'COMPLETE';

  return {
    generatedAt,
    seedUrl: seedFrom(artifacts),
    completeness,
    completenessReason:
      completeness === 'COMPLETE'
        ? 'Required discovery artifacts are present and the crawl was not truncated.'
        : completeness === 'PARTIAL'
          ? 'Some discovery artifacts or pages are incomplete. Gaps are listed; nothing was invented to fill them.'
          : 'Required discovery artifacts are missing.',
    artifacts: artifactRows,
    counts,
    gaps,
  };
}
