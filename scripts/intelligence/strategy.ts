import type { ClassifiedElement, ClassifiedPage, IntelligenceStrategy, StrategyAction, StrategyItem } from './types';

const PAGE_SUITES: ReadonlyArray<{
  suite: string;
  npmScript: string;
}> = [
  { suite: 'ui', npmScript: 'npm run test:ui' },
  { suite: 'visual', npmScript: 'npm run test:visual' },
  { suite: 'responsive', npmScript: 'npm run test:responsive' },
  { suite: 'accessibility', npmScript: 'npm run test:accessibility' },
  { suite: 'seo', npmScript: 'npm run test:seo' },
  { suite: 'content', npmScript: 'npm run test:content' },
  { suite: 'security', npmScript: 'npm run test:security' },
];

function pageLoaded(page: ClassifiedPage): boolean {
  if (page.status !== null && page.status >= 400) return false;
  return page.kind !== 'error';
}

function decideSuite(page: ClassifiedPage, suite: string): { action: StrategyAction; reason: string } {
  if (page.kind === 'gated') {
    return {
      action: 'BLOCKED',
      reason: 'Page is gated. Strategy will not invent credentials or bypass authentication.',
    };
  }

  if (page.kind === 'autoindex') {
    if (suite === 'seo' || suite === 'content') {
      return {
        action: 'NOT_APPLICABLE',
        reason: 'Existing SEO/content engines skip Apache-style directory listings.',
      };
    }
    if (suite === 'ui') {
      return { action: 'PLANNED', reason: 'Page-sanity / presence only on the observed listing.' };
    }
    return {
      action: 'NOT_TESTED',
      reason: 'Autoindex pages are not assigned visual, responsive, accessibility, or security strategy by default.',
    };
  }

  if (page.kind === 'error' || !pageLoaded(page)) {
    if (suite === 'ui') {
      return { action: 'PLANNED', reason: 'Record observed status / broken-page evidence. No invented recovery flow.' };
    }
    return {
      action: 'NOT_TESTED',
      reason: 'Page did not load successfully. Visual, SEO, content, and a11y strategy is not assigned.',
    };
  }

  if (page.kind === 'login' && suite === 'security') {
    return {
      action: 'PLANNED',
      reason: 'Observational security QA only (headers/HTTPS). Not a pentest and not a credential attack.',
    };
  }

  if (page.kind === 'form' && suite === 'ui') {
    return {
      action: 'PLANNED',
      reason: 'Field presence and boundary checks only. Generated checks never submit the form.',
    };
  }

  if (page.kind === 'unknown' && suite !== 'ui') {
    return {
      action: 'NOT_TESTED',
      reason: 'Page kind is unknown from observed evidence. Only UI presence is planned; other suites are not inferred.',
    };
  }

  if (suite === 'security' && page.kind !== 'login') {
    return {
      action: 'PLANNED',
      reason: 'Site-level observational security QA applies to loaded pages. Not a pentest.',
    };
  }

  return {
    action: 'PLANNED',
    reason: `Existing ${suite} suite applies to this loaded ${page.kind} page. Intelligence does not execute it.`,
  };
}

/**
 * Stage 3 — Strategy planning.
 * Maps classified pages to existing npm suites. Does not execute them.
 */
export function planIntelligenceStrategy(
  pages: ClassifiedPage[],
  elements: ClassifiedElement[],
  generatedAt: string = new Date().toISOString()
): IntelligenceStrategy {
  const items: StrategyItem[] = [];

  for (const page of pages) {
    for (const suite of PAGE_SUITES) {
      const { action, reason } = decideSuite(page, suite.suite);
      items.push({
        id: `strategy:${suite.suite}:${page.url}`,
        page: page.url,
        pageKind: page.kind,
        suite: suite.suite,
        npmScript: suite.npmScript,
        action,
        reason,
        destructive: false,
      });
    }
  }

  for (const el of elements) {
    if (el.risk !== 'destructive') continue;
    items.push({
      id: `strategy:destructive:${el.elementId}`,
      page: el.page,
      pageKind: pages.find((page) => page.url === el.page)?.kind ?? 'unknown',
      suite: 'ui',
      npmScript: 'npm run test:ui',
      action: 'NOT_TESTED',
      reason: 'Element is classified destructive. Safety policy forbids automatic interaction.',
      destructive: true,
    });
  }

  return {
    generatedAt,
    items,
    plannedCount: items.filter((row) => row.action === 'PLANNED').length,
    blockedCount: items.filter((row) => row.action === 'BLOCKED').length,
    notTestedCount: items.filter((row) => row.action === 'NOT_TESTED').length,
    requiresConfigurationCount: items.filter((row) => row.action === 'REQUIRES_CONFIGURATION').length,
    notApplicableCount: items.filter((row) => row.action === 'NOT_APPLICABLE').length,
  };
}
