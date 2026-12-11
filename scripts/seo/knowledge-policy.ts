import type { SeoFinding, SeoFindingStatus, SeoFindingType, SeoSeverity } from './types';
import type { SeoCaseSeverity, SeoFailureClass, SeoTestCase, SeoTopic } from './professional-types';

export type RankingMyth =
  | 'title-length'
  | 'meta-description-length'
  | 'exact-h1-count'
  | 'keyword-count'
  | 'keyword-density'
  | 'internal-link-count'
  | 'lighthouse-score'
  | 'structured-data-rich-result'
  | 'sitemap-guarantees-index'
  | 'canonical-guarantees-index'
  | 'robots-txt-indexing-control';

const BEST_PRACTICE_RULES = new Set([
  'missing-title',
  'title',
  'missing-meta-description',
  'meta-description',
  'missing-h1',
  'h1',
  'content-image-missing-alt',
  'images',
  'duplicate-title',
  'duplicate-meta-description',
  'mobile-viewport-missing',
  'mobile-viewport',
  'empty-heading',
  'js-seo-diff',
]);

const HARD_RULES = new Set([
  'https',
  'non-https',
  'canonical-unresolvable',
  'canonical-insecure',
  'json-ld-invalid',
  'robots-txt-html',
  'sitemap-advertised-404',
  'sitemap-body',
]);

/** Myths are recorded only as observations. They are never FAIL or CRITICAL. */
export function mythCheckOutcome(myth: RankingMyth): {
  myth: RankingMyth;
  findingType: 'OBSERVATION';
  status: 'NOTE';
  severity: 'INFO';
  hardFailure: false;
  sourceBasis: string;
} {
  return {
    myth,
    findingType: 'OBSERVATION',
    status: 'NOTE',
    severity: 'INFO',
    hardFailure: false,
    sourceBasis: sourceBasisFor('OBSERVATION', myth),
  };
}

export function sourceBasisFor(findingType: SeoFindingType, rule: string): string {
  switch (rule) {
    case 'https':
    case 'non-https':
    case 'canonical-insecure':
      return 'Google Search Central: HTTPS. An HTTPS finding is not a ranking guarantee.';
    case 'canonical':
    case 'canonical-unresolvable':
    case 'missing-canonical':
      return 'Google Search Central: canonical is a hint. A canonical does not guarantee indexing.';
    case 'robots-txt':
    case 'robots-txt-html':
    case 'robots-txt-absent':
    case 'crawlability':
      return 'Google robots.txt specification: robots.txt controls crawling, not indexing.';
    case 'sitemap':
    case 'sitemap-absent':
    case 'sitemap-advertised-404':
    case 'sitemap-body':
    case 'html-sitemap':
      return 'Google Search Central: a sitemap does not guarantee indexing.';
    case 'json-ld':
    case 'json-ld-invalid':
    case 'json-ld-absent':
      return 'schema.org JSON-LD. Valid structured data does not guarantee a rich result.';
    case 'missing-title':
    case 'title':
    case 'title-length':
      return 'Google Search Central title links. Exact title length is not a ranking law.';
    case 'missing-meta-description':
    case 'meta-description':
    case 'meta-description-length':
      return 'Google Search Central snippets. Exact meta description length is not a ranking law.';
    case 'missing-h1':
    case 'multiple-h1':
    case 'h1':
    case 'exact-h1-count':
      return 'WHATWG HTML headings. Exactly one H1 is not required.';
    case 'content-image-missing-alt':
    case 'images':
      return 'WHATWG HTML: informational images use alt. Empty alt is valid for decorative images.';
    case 'missing-open-graph':
    case 'open-graph':
      return 'Open Graph is a social-preview observation, not a Google ranking requirement.';
    case 'cwv-not-tested':
    case 'cwv-playwright-lab':
    case 'cwv-from-performance':
    case 'cwv-from-ui-timing':
      return 'Core Web Vitals are page-experience measures. A Lighthouse score does not mean a high ranking.';
    case 'keyword-density':
    case 'keyword-count':
      return 'Google Search Central: there is no required keyword count or keyword density.';
    case 'internal-link-count':
    case 'internal-links':
      return 'Google Search Central internal links. There is no required link count.';
    default:
      if (findingType === 'HARD TECHNICAL REQUIREMENT') {
        return 'Verifiable technical breakage only. This is not a ranking guarantee.';
      }
      if (findingType === 'BEST PRACTICE') {
        return 'Google Search Central / WHATWG best practice. Not an absolute ranking law.';
      }
      if (findingType === 'RECOMMENDATION') {
        return 'Recommendation tied to an observed finding. Not generic SEO advice and not a rank guarantee.';
      }
      return 'Observation only. Not scored as a failure and not a ranking law.';
  }
}

function findingTypeFor(rule: string, status: SeoFindingStatus, topic?: SeoTopic): SeoFindingType {
  if (HARD_RULES.has(rule) && (status === 'FAIL' || status === 'PASS' || status === 'WARNING')) {
    return 'HARD TECHNICAL REQUIREMENT';
  }
  if (rule === 'http-status' && (status === 'FAIL' || status === 'PASS')) return 'HARD TECHNICAL REQUIREMENT';
  if (rule === 'indexability' && status === 'FAIL') return 'HARD TECHNICAL REQUIREMENT';
  if (rule === 'sitemap-body' && status === 'FAIL') return 'HARD TECHNICAL REQUIREMENT';
  if (BEST_PRACTICE_RULES.has(rule)) return 'BEST PRACTICE';
  if (topic === 'titles' || topic === 'meta-descriptions' || topic === 'image-seo') return 'BEST PRACTICE';
  if (topic === 'https' && (status === 'FAIL' || status === 'PASS')) return 'HARD TECHNICAL REQUIREMENT';
  return 'OBSERVATION';
}

function downgradeStatus(
  rule: string,
  status: SeoFindingStatus,
  severity: SeoCaseSeverity
): { status: SeoFindingStatus; severity: SeoCaseSeverity; failureClass: SeoFailureClass | null | undefined } {
  if (rule === 'missing-title' && status === 'FAIL') {
    return { status: 'WARNING', severity: 'MEDIUM', failureClass: 'CONTENT' };
  }
  if (rule === 'missing-meta-description' && status === 'FAIL') {
    return { status: 'WARNING', severity: 'MEDIUM', failureClass: 'CONTENT' };
  }
  if (rule === 'content-image-missing-alt' && status === 'FAIL') {
    return { status: 'WARNING', severity: 'MEDIUM', failureClass: 'CONTENT' };
  }
  if (rule === 'empty-heading' && status === 'FAIL') {
    return { status: 'WARNING', severity: 'LOW', failureClass: 'CONTENT' };
  }
  if (rule === 'duplicate-title' || rule === 'duplicate-meta-description') {
    if (status === 'FAIL') return { status: 'WARNING', severity: 'LOW', failureClass: 'CONTENT' };
  }
  if (rule === 'multiple-h1' && (status === 'FAIL' || status === 'WARNING')) {
    return { status: 'NOTE', severity: 'INFO', failureClass: null };
  }
  if (rule === 'missing-canonical' && (status === 'FAIL' || status === 'WARNING')) {
    return { status: 'NOTE', severity: 'INFO', failureClass: null };
  }
  if (rule === 'missing-open-graph' && status === 'FAIL') {
    return { status: 'NOTE', severity: 'INFO', failureClass: null };
  }
  if ((rule === 'url-quality' || rule.startsWith('variant-') || rule === 'content-word-count') && status === 'WARNING') {
    return { status: 'NOTE', severity: 'INFO', failureClass: null };
  }
  if (
    (rule === 'title-length' ||
      rule === 'meta-description-length' ||
      rule === 'keyword-density' ||
      rule === 'keyword-count' ||
      rule === 'internal-link-count' ||
      rule === 'exact-h1-count') &&
    (status === 'FAIL' || status === 'WARNING')
  ) {
    return { status: 'NOTE', severity: 'INFO', failureClass: null };
  }
  return { status, severity, failureClass: undefined };
}

export type SeoPolicyDraft = Omit<SeoTestCase, 'findingType' | 'sourceBasis'>;

export function applyKnowledgePolicy(row: SeoPolicyDraft): SeoTestCase {
  const adjusted = downgradeStatus(row.rule, row.status, row.severity);
  const findingType = findingTypeFor(row.rule, adjusted.status, row.topic);
  const severity =
    findingType === 'OBSERVATION' && adjusted.status === 'NOTE' ? 'INFO' : adjusted.severity;
  const capped: SeoCaseSeverity =
    findingType !== 'HARD TECHNICAL REQUIREMENT' && severity === 'CRITICAL' ? 'MEDIUM' : severity;
  return {
    ...row,
    status: adjusted.status,
    severity: capped,
    failureClass: adjusted.failureClass === undefined ? row.failureClass : adjusted.failureClass,
    findingType,
    sourceBasis: sourceBasisFor(findingType, row.rule),
  };
}

export function applyKnowledgePolicyToFinding(row: SeoFinding): SeoFinding {
  const severityIn = (row.severity === 'critical'
    ? 'CRITICAL'
    : row.severity === 'high'
      ? 'HIGH'
      : row.severity === 'medium'
        ? 'MEDIUM'
        : row.severity === 'low'
          ? 'LOW'
          : 'INFO') as SeoCaseSeverity;
  const adjusted = downgradeStatus(row.rule, row.status ?? 'NOTE', severityIn);
  const findingType = findingTypeFor(row.rule, adjusted.status);
  const severity = (
    findingType === 'OBSERVATION' && adjusted.status === 'NOTE' ? 'info' : adjusted.severity.toLowerCase()
  ) as SeoSeverity;
  const safeSeverity: SeoSeverity =
    findingType !== 'HARD TECHNICAL REQUIREMENT' && severity === 'critical' ? 'medium' : severity;
  return {
    ...row,
    status: adjusted.status,
    severity: safeSeverity,
    findingType,
    sourceBasis: sourceBasisFor(findingType, row.rule),
  };
}

export function recommendationForFinding(row: SeoTestCase): string | null {
  if (row.findingType !== 'HARD TECHNICAL REQUIREMENT' && row.findingType !== 'BEST PRACTICE') return null;
  if (row.status !== 'FAIL' && row.status !== 'WARNING') return null;
  switch (row.rule) {
    case 'missing-meta-description':
      return `Add a meta description on ${row.pageUrl}. Observed: meta description absent. ${row.sourceBasis}`;
    case 'missing-title':
      return `Add a title element on ${row.pageUrl}. Observed: title empty. ${row.sourceBasis}`;
    case 'missing-h1':
      return `Add a text heading for the main content on ${row.pageUrl}. Observed: no H1. ${row.sourceBasis}`;
    case 'content-image-missing-alt':
      return `Add alt text to informational images on ${row.pageUrl}. ${row.sourceBasis}`;
    case 'json-ld-invalid':
      return `Fix the invalid JSON-LD on ${row.pageUrl}. ${row.sourceBasis}`;
    case 'https':
    case 'non-https':
      return `Serve ${row.pageUrl} over HTTPS. ${row.sourceBasis}`;
    case 'canonical-unresolvable':
    case 'canonical-insecure':
      return `Fix the canonical URL on ${row.pageUrl}. Observed: ${row.actual}. ${row.sourceBasis}`;
    case 'robots-txt-html':
      return `Replace the HTML response at ${row.pageUrl} with a robots.txt document. ${row.sourceBasis}`;
    case 'sitemap-advertised-404':
    case 'sitemap-body':
      return `Fix the sitemap advertised for ${row.pageUrl}. ${row.sourceBasis}`;
    default:
      return `Address the observed ${row.rule} result on ${row.pageUrl}. Actual: ${row.actual}. ${row.sourceBasis}`;
  }
}
