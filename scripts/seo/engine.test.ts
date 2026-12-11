import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assembleProfessionalSeo } from './assemble';
import type { ProfessionalBuildInput, ProfessionalPage } from './cases';
import { SEO_REPORT_SUBSECTION_TITLES } from './professional-types';
import { extractSeoSignals } from './signals';
import { classifyIndexability } from './inventory';
import { buildInventory } from './cases';
import { categoryStatus } from './score';

function page(overrides: Partial<ProfessionalPage> = {}): ProfessionalPage {
  const html = `<!DOCTYPE html><html lang="en"><head>
    <title>Example</title>
    <meta name="description" content="A description that is long enough to observe.">
    <link rel="canonical" href="https://example.com/">
    <meta name="viewport" content="width=device-width, initial-scale=1">
  </head><body>
    <h1>Example</h1>
    <img src="/decor.png" alt="">
    <img src="/icon.png" role="presentation">
    <p>Visible words for the content signal check on this page.</p>
  </body></html>`;
  const signals = extractSeoSignals(html, 'initial-html', 'https://example.com/');
  return {
    url: 'https://example.com/',
    finalUrl: 'https://example.com/',
    status: 200,
    headers: {},
    htmlExcerpt: '<head><title>Example</title></head>',
    initial: signals,
    rendered: signals,
    inbound: 0,
    lcpMs: null,
    cls: null,
    mobileOverflow: false,
    screenshot: null,
    browserError: null,
    ...overrides,
  };
}

function input(pages: ProfessionalPage[], extra: Partial<ProfessionalBuildInput> = {}): ProfessionalBuildInput {
  return {
    target: 'https://example.com/',
    pages,
    truncated: false,
    robots: { url: 'https://example.com/robots.txt', status: 404, body: '', contentType: 'text/plain' },
    robotsRules: null,
    robotsKnown: false,
    sitemaps: [
      {
        url: 'https://example.com/sitemap.xml',
        source: 'well-known',
        status: 404,
        body: '',
        contentType: 'text/plain',
      },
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
    ...extra,
  };
}

test('decorative empty alt is not an image SEO failure', () => {
  const result = assembleProfessionalSeo({
    ...input([page()]),
    executionId: 'test-exec',
    generatedAt: '2026-10-07T00:00:00.000Z',
    maxPages: 20,
  });
  const images = result.cases.filter((row) => row.topic === 'image-seo');
  assert.equal(images.length, 1);
  assert.equal(images[0]?.status, 'PASS');
  assert.notEqual(images[0]?.status, 'FAIL');
});

test('a missing sitemap is not a failure and hreflang stays not applicable', () => {
  const result = assembleProfessionalSeo({
    ...input([page()]),
    executionId: 'test-exec',
    generatedAt: '2026-10-07T00:00:00.000Z',
    maxPages: 20,
  });
  const sitemap = result.cases.find((row) => row.rule === 'sitemap-absent');
  const hreflang = result.cases.find((row) => row.rule === 'hreflang-not-applicable');
  assert.equal(sitemap?.status, 'NOT_APPLICABLE');
  assert.notEqual(sitemap?.status, 'FAIL');
  assert.equal(hreflang?.status, 'NOT_APPLICABLE');
  assert.equal(result.subsections.length, 27);
  assert.equal(result.subsections[0]?.title, SEO_REPORT_SUBSECTION_TITLES[0]);
  assert.equal(result.subsections[26]?.title, 'Recommendations');
  assert.match(result.subsections[25]?.lists.join('\n') ?? '', /Search Console/);
  assert.match(result.subsections[25]?.lists.join('\n') ?? '', /Rich results are not guaranteed/);
});

test('content images without alt fail, and a critical HTTP failure is not a pass', () => {
  const html = `<html><head><title>Insecure</title><meta name="description" content="desc"></head><body><h1>Insecure</h1><img src="/photo.png"></body></html>`;
  const insecure = page({
    url: 'http://example.com/',
    finalUrl: 'http://example.com/',
    initial: extractSeoSignals(html, 'initial-html', 'http://example.com/'),
    rendered: extractSeoSignals(html, 'rendered-dom', 'http://example.com/'),
  });
  const result = assembleProfessionalSeo({
    ...input([insecure], { target: 'http://example.com/' }),
    executionId: 'test-exec',
    generatedAt: '2026-10-07T00:00:00.000Z',
    maxPages: 20,
  });
  assert.equal(result.cases.find((row) => row.rule === 'https')?.severity, 'CRITICAL');
  assert.equal(result.cases.find((row) => row.rule === 'https')?.status, 'FAIL');
  assert.equal(result.passed, false);
  assert.equal(result.overallStatus, 'FAIL');
  assert.ok(result.criticalFailCount > 0);
  assert.match(result.scoreNote, /critical failure/i);
  assert.equal(result.cases.find((row) => row.rule === 'content-image-missing-alt')?.status, 'WARNING');
  assert.equal(result.cases.find((row) => row.rule === 'content-image-missing-alt')?.findingType, 'BEST PRACTICE');
  assert.ok(result.recommendations.some((row) => row.testId === result.cases.find((item) => item.rule === 'https')?.testId));
  assert.notEqual(result.coverage.complete, true);
});

test('blocked and unknown checks are not category PASS', () => {
  assert.equal(
    categoryStatus([
      {
        testId: 'SEO-TECH-001',
        category: 'technical-seo',
        topic: 'http-status',
        pageUrl: 'https://example.com/',
        requirement: '',
        objective: '',
        preconditions: '',
        method: '',
        expected: '',
        actual: '',
        status: 'BLOCKED',
        severity: 'MEDIUM',
        failureClass: 'NETWORK',
        reason: 'down',
        rule: 'http-status',
        evidenceId: null,
        findingType: 'OBSERVATION',
        sourceBasis: 'Blocked fetch is not an SEO defect.',
      },
    ]),
    'BLOCKED'
  );
  const decision = classifyIndexability({
    url: 'https://example.com/secret',
    status: 200,
    robotsMeta: 'noindex',
    googlebotMeta: null,
    xRobotsTag: null,
    canonical: 'https://example.com/secret',
    robotsDisallow: false,
    inSitemap: true,
  });
  assert.equal(decision.indexability, 'CONFLICTING_SIGNALS');
  const inventory = buildInventory(
    input([page()], {
      robotsKnown: true,
      robotsRules: { disallow: [], allow: [] },
      robots: { url: 'https://example.com/robots.txt', status: 404, body: '', contentType: 'text/plain' },
    })
  );
  assert.equal(inventory[0]?.crawlability, 'CRAWLABLE');
  assert.notEqual(inventory[0]?.indexability, 'UNKNOWN');
});

test('invalid JSON-LD fails without requiring Product schema', () => {
  const html = `<html><head><title>T</title><meta name="description" content="d"><script type="application/ld+json">{not json}</script></head><body><h1>T</h1></body></html>`;
  const broken = page({
    initial: extractSeoSignals(html, 'initial-html', 'https://example.com/'),
    rendered: null,
  });
  const result = assembleProfessionalSeo({
    ...input([broken]),
    executionId: 'test-exec',
    generatedAt: '2026-10-07T00:00:00.000Z',
    maxPages: 20,
  });
  const schema = result.cases.find((row) => row.rule === 'json-ld-invalid');
  assert.equal(schema?.status, 'FAIL');
  assert.equal(schema?.findingType, 'HARD TECHNICAL REQUIREMENT');
  assert.match(schema?.sourceBasis ?? '', /does not guarantee a rich result/i);
  assert.equal(schema?.testId.startsWith('SEO-SCHEMA-'), true);
  assert.equal(result.cases.some((row) => /product schema is required/i.test(row.actual)), false);
});
