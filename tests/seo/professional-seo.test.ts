import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assembleProfessionalSeo } from '../../scripts/seo/assemble';
import type { ProfessionalBuildInput, ProfessionalPage } from '../../scripts/seo/cases';
import { SEO_REPORT_SUBSECTION_TITLES, SEO_SAFE_LIMITATIONS } from '../../scripts/seo/professional-types';
import { extractSeoSignals } from '../../scripts/seo/signals';
import { categoryStatus } from '../../scripts/seo/score';

function signals(html: string, url: string) {
  return extractSeoSignals(html, 'initial-html', url);
}

function page(): ProfessionalPage {
  const url = 'https://example.com/docs';
  const html = `<html><head><title>Docs</title><meta name="description" content="Documentation page."><link rel="canonical" href="${url}"></head><body><h1>Docs</h1><img alt="" src="/d.png"></body></html>`;
  const parsed = signals(html, url);
  return {
    url,
    finalUrl: url,
    status: 200,
    headers: {},
    htmlExcerpt: '<title>Docs</title>',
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

function input(): ProfessionalBuildInput {
  return {
    target: 'https://example.com/docs',
    pages: [page()],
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
}

test('SEO contract keeps 27 report subsections and does not rank the site', () => {
  const result = assembleProfessionalSeo({
    ...input(),
    executionId: 'contract',
    generatedAt: '2026-10-07T00:00:00.000Z',
    maxPages: 20,
  });
  assert.equal(result.subsections.length, 27);
  assert.deepEqual(
    result.subsections.map((row) => row.title),
    [...SEO_REPORT_SUBSECTION_TITLES]
  );
  assert.equal(result.subsections[0]?.title, 'Executive Summary');
  assert.equal(result.subsections[26]?.title, 'Recommendations');
  assert.match(result.scoreNote, /not a Google ranking/i);
  assert.ok(SEO_SAFE_LIMITATIONS.some((line) => /Search Console/i.test(line)));
  assert.ok(result.cases.some((row) => row.testId.startsWith('SEO-TECH-')));
  assert.ok(result.cases.some((row) => row.testId.startsWith('SEO-ONPAGE-')));
  assert.equal(result.cases.find((row) => row.rule === 'sitemap-absent')?.status, 'NOT_APPLICABLE');
  assert.equal(result.cases.find((row) => row.rule === 'hreflang-not-applicable')?.status, 'NOT_APPLICABLE');
  assert.equal(result.coverage.complete, false);
});

test('unquoted viewport meta is observed', () => {
  const parsed = extractSeoSignals(
    '<html><head><meta name=viewport content="width=device-width, initial-scale=1"><title>T</title></head><body><h1>T</h1></body></html>',
    'initial-html',
    'https://example.com/'
  );
  assert.equal(parsed.viewport, 'width=device-width, initial-scale=1');
});

test('blocked SEO checks are not category PASS', () => {
  assert.equal(
    categoryStatus([
      {
        testId: 'SEO-TECH-001',
        category: 'technical-seo',
        topic: 'cwv',
        pageUrl: 'https://example.com/docs',
        requirement: 'CWV',
        objective: 'Record metrics',
        preconditions: 'Performance artifact',
        method: 'Read artifact',
        expected: 'Metrics or NOT_TESTED',
        actual: 'Browser failed',
        status: 'BLOCKED',
        severity: 'MEDIUM',
        failureClass: 'TEST_AUTOMATION',
        reason: 'Browser failed',
        rule: 'js-seo-blocked',
        evidenceId: null,
        findingType: 'OBSERVATION',
        sourceBasis: 'Browser failure is not an SEO defect.',
      },
    ]),
    'BLOCKED'
  );
});
