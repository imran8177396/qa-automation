import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assembleProfessionalSeo } from './assemble';
import type { ProfessionalBuildInput, ProfessionalPage } from './cases';
import { mythCheckOutcome } from './knowledge-policy';
import { extractSeoSignals } from './signals';
import { scoreCategories } from './score';

function pageFrom(html: string, url = 'https://example.com/guide'): ProfessionalPage {
  const parsed = extractSeoSignals(html, 'initial-html', url);
  return {
    url,
    finalUrl: url,
    status: 200,
    headers: {},
    htmlExcerpt: html.slice(0, 200),
    initial: parsed,
    rendered: parsed,
    inbound: 1,
    lcpMs: null,
    cls: null,
    mobileOverflow: false,
    screenshot: null,
    browserError: null,
  };
}

function run(html: string) {
  const url = 'https://example.com/guide';
  const input: ProfessionalBuildInput = {
    target: url,
    pages: [pageFrom(html, url)],
    truncated: false,
    robots: { url: 'https://example.com/robots.txt', status: 404, body: '', contentType: 'text/plain' },
    robotsRules: { disallow: [], allow: [] },
    robotsKnown: true,
    sitemaps: [
      { url: 'https://example.com/sitemap.xml', source: 'well-known', status: 404, body: '', contentType: 'text/plain' },
    ],
    sitemapLocs: [],
    variants: [],
    internationalConfigured: false,
    lighthouse: null,
    performanceUi: null,
    correlations: {
      accessibility: { available: false, path: 'reports/accessibility/summary.json', status: null, failCount: null },
      content: { available: false, path: 'reports/content/summary.json', status: null, failCount: null },
      performance: { available: false, path: 'reports/performance/stage.json', status: null },
    },
    htmlSitemapFound: false,
    paginationDiscovered: false,
  };
  return assembleProfessionalSeo({ ...input, executionId: 'policy', generatedAt: '2026-10-07T00:00:00.000Z', maxPages: 20 });
}

test('title length, H1 count, and keyword density are not hard failures', () => {
  for (const myth of ['title-length', 'meta-description-length', 'exact-h1-count', 'keyword-count', 'keyword-density', 'internal-link-count'] as const) {
    const outcome = mythCheckOutcome(myth);
    assert.equal(outcome.findingType, 'OBSERVATION');
    assert.equal(outcome.status, 'NOTE');
    assert.equal(outcome.hardFailure, false);
    assert.notEqual(outcome.severity, 'CRITICAL');
  }

  const longTitle = 'Keyword '.repeat(40);
  const longDescription = 'best keyword '.repeat(30);
  const html = `<html><head><title>${longTitle}</title><meta name="description" content="${longDescription}"></head><body><h1>One</h1><h1>Two</h1><h1>Three</h1><p>${'keyword '.repeat(50)}</p></body></html>`;
  const result = run(html);
  const title = result.cases.find((row) => row.rule === 'title');
  const headings = result.cases.find((row) => row.rule === 'multiple-h1');
  assert.equal(title?.status, 'PASS');
  assert.notEqual(title?.status, 'FAIL');
  assert.equal(headings?.status, 'NOTE');
  assert.equal(headings?.findingType, 'OBSERVATION');
  assert.equal(result.cases.some((row) => row.rule === 'keyword-density' && row.status === 'FAIL'), false);
  assert.equal(
    result.cases.some(
      (row) =>
        row.findingType === 'OBSERVATION' && (row.status === 'FAIL' || row.severity === 'CRITICAL')
    ),
    false
  );
  const onPage = scoreCategories(result.cases).find((row) => row.id === 'on-page-seo');
  assert.equal(onPage?.failed, 0);
});

test('a missing meta description is a best-practice warning with a tied recommendation', () => {
  const html = '<html><head><title>Docs</title></head><body><h1>Docs</h1></body></html>';
  const result = run(html);
  const meta = result.cases.find((row) => row.rule === 'missing-meta-description');
  assert.equal(meta?.status, 'WARNING');
  assert.equal(meta?.findingType, 'BEST PRACTICE');
  assert.notEqual(meta?.severity, 'CRITICAL');
  const recommendation = result.recommendations.find((row) => row.testId === meta?.testId);
  assert.ok(recommendation);
  assert.equal(recommendation?.findingType, 'RECOMMENDATION');
  assert.equal(recommendation?.basedOnFindingType, 'BEST PRACTICE');
  assert.match(recommendation?.recommendation ?? '', /meta description/i);
  assert.match(recommendation?.sourceBasis ?? '', /Google Search Central/);
  assert.doesNotMatch(recommendation?.recommendation ?? '', /will rank|rank #1|guarantees indexing/i);
  assert.equal(result.cases.every((row) => row.findingType && row.sourceBasis), true);
});
