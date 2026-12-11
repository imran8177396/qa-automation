import type { RobotsRules } from '../core/robots';
import { classifyIndexability, classifyUrlRole, robotsDisallowFor } from './inventory';
import { applyKnowledgePolicy } from './knowledge-policy';
import type { SeoFailureClass, SeoTestCase, SeoTopic, SeoUrlInventoryRow } from './professional-types';
import type { PageSignals } from './signals';

export interface ProfessionalPage {
  url: string;
  finalUrl: string | null;
  status: number | null;
  error?: string;
  headers: Record<string, string>;
  htmlExcerpt: string | null;
  initial: PageSignals | null;
  rendered: PageSignals | null;
  inbound: number;
  lcpMs: number | null;
  cls: number | null;
  mobileOverflow: boolean | null;
  screenshot: string | null;
  browserError: string | null;
}

export interface VariantProbe {
  label: string;
  url: string;
  status: number | null;
  location: string | null;
  error?: string;
}

export interface SitemapProbe {
  url: string;
  source: 'well-known' | 'robots';
  status: number | null;
  body: string;
  error?: string;
  contentType: string;
}

export interface ProfessionalBuildInput {
  target: string;
  pages: ProfessionalPage[];
  truncated: boolean;
  robots: { url: string; status: number | null; body: string; error?: string; contentType: string };
  robotsRules: RobotsRules | null;
  robotsKnown: boolean;
  sitemaps: SitemapProbe[];
  sitemapLocs: string[];
  variants: VariantProbe[];
  internationalConfigured: boolean;
  lighthouse: { lcpMs: number | null; cls: number | null; inpMs: number | null; source: string } | null;
  performanceUi: { lcpMs: number | null; cls: number | null; source: string } | null;
  correlations: {
    accessibility: { available: boolean; path: string; status: string | null; failCount: number | null };
    content: { available: boolean; path: string; status: string | null; failCount: number | null };
    performance: { available: boolean; path: string; status: string | null };
  };
  htmlSitemapFound: boolean;
  paginationDiscovered: boolean;
}

const PREFIX_BY_TOPIC: Record<SeoTopic, string> = {
  'http-status': 'SEO-TECH',
  https: 'SEO-TECH',
  'url-quality': 'SEO-TECH',
  cwv: 'SEO-TECH',
  mobile: 'SEO-TECH',
  'js-seo': 'SEO-TECH',
  titles: 'SEO-ONPAGE',
  'meta-descriptions': 'SEO-ONPAGE',
  headings: 'SEO-ONPAGE',
  'content-signals': 'SEO-ONPAGE',
  'open-graph': 'SEO-ONPAGE',
  canonical: 'SEO-CANONICAL',
  robots: 'SEO-ROBOTS',
  sitemap: 'SEO-SITEMAP',
  'structured-data': 'SEO-SCHEMA',
  hreflang: 'SEO-HREFLANG',
  'internal-linking': 'SEO-LINK',
  'image-seo': 'SEO-IMAGE',
  indexing: 'SEO-INDEX',
  'crawl-index': 'SEO-INDEX',
};

function idFactory(): (topic: SeoTopic) => string {
  const seq: Record<string, number> = {};
  return (topic) => {
    const prefix = PREFIX_BY_TOPIC[topic];
    seq[prefix] = (seq[prefix] ?? 0) + 1;
    return `${prefix}-${String(seq[prefix]).padStart(3, '0')}`;
  };
}

function directiveBlob(value: string | null): string {
  return (value ?? '').toLowerCase();
}

function signalsOf(page: ProfessionalPage): PageSignals | null {
  return page.initial ?? page.rendered;
}

function xRobots(headers: Record<string, string>): string | null {
  return headers['x-robots-tag'] ?? headers['X-Robots-Tag'] ?? null;
}

function loopback(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

function make(
  next: (topic: SeoTopic) => string,
  topic: SeoTopic,
  partial: Omit<SeoTestCase, 'testId' | 'topic' | 'evidenceId' | 'findingType' | 'sourceBasis'>
): SeoTestCase {
  return applyKnowledgePolicy({ ...partial, testId: next(topic), topic, evidenceId: null });
}

export function buildInventory(input: ProfessionalBuildInput): SeoUrlInventoryRow[] {
  const seed = input.pages[0]?.url ?? input.target;
  return input.pages.map((page) => {
    const signals = signalsOf(page);
    const role = classifyUrlRole({
      url: page.url,
      seedUrl: seed,
      status: page.status,
      signals,
      inbound: page.inbound,
      truncated: input.truncated,
    });
    const decision = classifyIndexability({
      url: page.url,
      status: page.status,
      robotsMeta: signals?.robotsMeta ?? null,
      googlebotMeta: signals?.googlebotMeta ?? null,
      xRobotsTag: xRobots(page.headers),
      canonical: signals?.canonical ?? null,
      robotsDisallow: input.robotsKnown ? robotsDisallowFor(page.url, input.robotsRules) : null,
      inSitemap: input.sitemapLocs.length === 0 ? null : input.sitemapLocs.includes(page.url),
    });
    return {
      url: page.url,
      httpStatus: page.status,
      urlClass: role.urlClass,
      crawlability: decision.crawlability,
      indexability: decision.indexability,
      indexabilityNote: decision.note,
      inSitemap: input.sitemapLocs.length === 0 ? null : input.sitemapLocs.includes(page.url),
      orphan: role.orphan,
    };
  });
}

export function buildProfessionalCases(input: ProfessionalBuildInput, inventory: SeoUrlInventoryRow[]): SeoTestCase[] {
  const next = idFactory();
  const cases: SeoTestCase[] = [];
  const push = (row: SeoTestCase) => cases.push(row);

  for (const page of input.pages) {
    push(httpCase(next, page));
    push(httpsCase(next, page));
    push(canonicalCase(next, page));
    push(titleCase(next, page));
    push(descriptionCase(next, page));
    push(headingCase(next, page));
    push(indexingCase(next, page));
    push(imageCase(next, page));
    push(schemaCase(next, page));
    push(openGraphCase(next, page));
    push(contentCase(next, page));
    push(urlQualityCase(next, page));
    push(jsCase(next, page));
    const row = inventory.find((item) => item.url === page.url);
    if (row) {
      push(indexStatusCase(next, page, row));
      push(crawlStatusCase(next, page, row));
    }
  }

  push(robotsCase(next, input));
  for (const sitemap of input.sitemaps) push(sitemapCase(next, sitemap));
  if (input.sitemaps.length === 0) {
    push(
      make(next, 'sitemap', {
        category: 'crawlability',
        pageUrl: input.target,
        requirement: 'XML sitemap is checked only when a URL is known.',
        objective: 'Avoid inventing a sitemap requirement.',
        preconditions: 'Origin could not be resolved.',
        method: 'No sitemap GET was sent.',
        expected: 'A sitemap URL from the origin or robots.txt',
        actual: 'No sitemap URL was probed.',
        status: 'BLOCKED',
        severity: 'MEDIUM',
        failureClass: 'CONFIGURATION',
        reason: 'Origin was not available.',
        rule: 'sitemap-missing-origin',
      })
    );
  }
  push(htmlSitemapCase(next, input));
  push(hreflangCase(next, input));
  for (const variant of input.variants) push(variantCase(next, variant));
  push(linkingCase(next, input, inventory));
  push(cwvCase(next, input));
  push(mobileCase(next, input));
  push(correlationCase(next, 'accessibility', input.correlations.accessibility, input.target));
  push(correlationCase(next, 'content', input.correlations.content, input.target));
  push(correlationCase(next, 'performance', input.correlations.performance, input.target));
  if (!input.paginationDiscovered) {
    push(
      make(next, 'url-quality', {
        category: 'on-page-seo',
        pageUrl: input.target,
        requirement: 'Pagination is checked when rel=next/prev or a pagination pattern is discovered.',
        objective: 'Do not invent pagination URLs.',
        preconditions: 'Bounded crawl completed.',
        method: 'Discovery and HTML link rel inspection.',
        expected: 'Pagination markup when the site uses it',
        actual: 'No pagination was discovered.',
        status: 'NOT_APPLICABLE',
        severity: 'INFO',
        failureClass: null,
        reason: 'Pagination was not discovered or configured.',
        rule: 'pagination-not-discovered',
      })
    );
  }

  return cases;
}

function httpCase(next: (topic: SeoTopic) => string, page: ProfessionalPage): SeoTestCase {
  let status: SeoTestCase['status'] = 'UNKNOWN';
  let severity: SeoTestCase['severity'] = 'INFO';
  let failureClass: SeoFailureClass | null = null;
  let actual = page.error ?? 'no status';
  if (page.status == null) {
    status = 'BLOCKED';
    severity = 'MEDIUM';
    failureClass = page.error ? 'NETWORK' : 'UNKNOWN';
    actual = page.error ?? 'no HTTP status';
  } else if (page.status >= 500) {
    status = 'FAIL';
    severity = 'HIGH';
    failureClass = 'ENVIRONMENT';
    actual = `HTTP ${page.status}`;
  } else if (page.status >= 200 && page.status < 300) {
    status = 'PASS';
    actual = `HTTP ${page.status}`;
  } else if (page.status >= 300 && page.status < 400) {
    status = 'NOTE';
    actual = `HTTP ${page.status} redirect. A non-200 is not automatically a defect.`;
  } else if (page.status === 404 || page.status === 410) {
    status = 'NOTE';
    actual = `HTTP ${page.status}. The missing document was not classified as a sitewide SEO defect.`;
  } else if (page.status === 401 || page.status === 403) {
    status = 'REQUIRES_REVIEW';
    severity = 'LOW';
    failureClass = null;
    actual = `HTTP ${page.status}. Access control was not treated as an SEO defect.`;
  } else {
    status = 'WARNING';
    severity = 'LOW';
    actual = `HTTP ${page.status}. A non-200 was recorded and not auto-failed.`;
  }
  return make(next, 'http-status', {
    category: 'technical-seo',
    pageUrl: page.url,
    requirement: 'Record the HTTP status. Do not treat every non-200 as a defect.',
    objective: 'Observe whether the URL responded, redirected, or failed.',
    preconditions: 'URL was inside the bounded same-origin crawl.',
    method: 'Discovery navigation status, confirmed with the page GET when HTML was fetched.',
    expected: '2xx for a document that was crawled as a page; other statuses classified, not all failed',
    actual,
    status,
    severity,
    failureClass,
    reason: status === 'BLOCKED' ? actual : null,
    rule: 'http-status',
  });
}

function httpsCase(next: (topic: SeoTopic) => string, page: ProfessionalPage): SeoTestCase {
  const secure = page.url.startsWith('https://');
  const local = loopback(page.url);
  return make(next, 'https', {
    category: 'technical-seo',
    pageUrl: page.url,
    requirement: 'Public pages are served over HTTPS.',
    objective: 'Observe the URL scheme.',
    preconditions: 'Discovered URL.',
    method: 'URL scheme inspection. Loopback HTTP is not failed.',
    expected: 'https:// for a public origin',
    actual: local ? `${page.url} (loopback)` : page.url,
    status: secure || local ? 'PASS' : 'FAIL',
    severity: secure || local ? 'INFO' : 'CRITICAL',
    failureClass: secure || local ? null : 'CONFIGURATION',
    reason: null,
    rule: 'https',
  });
}

function canonicalCase(next: (topic: SeoTopic) => string, page: ProfessionalPage): SeoTestCase {
  const signals = signalsOf(page);
  if (!signals || page.status == null || page.status >= 400) {
    return make(next, 'canonical', {
      category: 'on-page-seo',
      pageUrl: page.url,
      requirement: 'Canonical link is observed when the document was fetched.',
      objective: 'Record the canonical without inventing a preferred URL.',
      preconditions: 'Fetched HTML.',
      method: 'Parse link rel=canonical from initial HTML or discovery DOM.',
      expected: 'A resolvable canonical when the page publishes one',
      actual: signals ? 'Document was not a successful HTML fetch.' : 'HTML was not available.',
      status: page.status != null && page.status >= 400 ? 'NOT_APPLICABLE' : 'BLOCKED',
      severity: 'INFO',
      failureClass: page.status != null && page.status >= 400 ? null : 'NETWORK',
      reason: page.status != null && page.status >= 400 ? 'Non-success document.' : 'HTML was not fetched.',
      rule: 'canonical',
    });
  }
  if (!signals.canonical) {
    return make(next, 'canonical', {
      category: 'on-page-seo',
      pageUrl: page.url,
      requirement: 'A canonical link is recommended when duplicate URLs can exist.',
      objective: 'Observe whether a canonical is published.',
      preconditions: 'Successful HTML fetch.',
      method: 'Parse link rel=canonical.',
      expected: 'A canonical href',
      actual: 'No canonical link.',
      status: 'WARNING',
      severity: 'LOW',
      failureClass: 'SEO_IMPLEMENTATION',
      reason: null,
      rule: 'missing-canonical',
    });
  }
  let resolved = signals.canonical;
  try {
    resolved = new URL(signals.canonical, page.url).href;
  } catch {
    return make(next, 'canonical', {
      category: 'on-page-seo',
      pageUrl: page.url,
      requirement: 'Canonical href resolves.',
      objective: 'Parse the canonical.',
      preconditions: 'Canonical attribute present.',
      method: 'URL resolution against the page URL.',
      expected: 'Resolvable href',
      actual: signals.canonical,
      status: 'FAIL',
      severity: 'MEDIUM',
      failureClass: 'SEO_IMPLEMENTATION',
      reason: null,
      rule: 'canonical-unresolvable',
    });
  }
  if (page.url.startsWith('https://') && resolved.startsWith('http://')) {
    return make(next, 'canonical', {
      category: 'on-page-seo',
      pageUrl: page.url,
      requirement: 'An HTTPS page does not publish an HTTP canonical.',
      objective: 'Detect an insecure canonical on an HTTPS document.',
      preconditions: 'Canonical href resolved.',
      method: 'Compare the page scheme with the canonical scheme.',
      expected: 'HTTPS canonical on an HTTPS page',
      actual: resolved,
      status: 'FAIL',
      severity: 'HIGH',
      failureClass: 'SEO_IMPLEMENTATION',
      reason: 'Insecure canonical observed on an HTTPS page.',
      rule: 'canonical-insecure',
    });
  }
  return make(next, 'canonical', {
    category: 'on-page-seo',
    pageUrl: page.url,
    requirement: 'Canonical is present and resolvable. A different target is not judged wrong. A canonical does not guarantee indexing.',
    objective: 'Record the canonical target.',
    preconditions: 'Successful HTML fetch.',
    method: 'Parse and resolve link rel=canonical.',
    expected: 'Resolvable canonical',
    actual: resolved,
    status: 'PASS',
    severity: 'INFO',
    failureClass: null,
    reason: null,
    rule: 'canonical',
  });
}

function titleCase(next: (topic: SeoTopic) => string, page: ProfessionalPage): SeoTestCase {
  const title = signalsOf(page)?.title?.trim() ?? '';
  const unavailable = !signalsOf(page) || (page.status != null && page.status >= 400);
  return make(next, 'titles', {
    category: 'on-page-seo',
    pageUrl: page.url,
    requirement: 'A fetched document has a non-empty title.',
    objective: 'Observe the title element.',
    preconditions: 'HTML available.',
    method: 'Read title from initial HTML, else discovery DOM.',
    expected: 'Non-empty title',
    actual: unavailable ? 'Title was not read because HTML or a success document was absent.' : title || '(empty)',
    status: unavailable ? (page.status != null && page.status >= 400 ? 'NOT_APPLICABLE' : 'BLOCKED') : title ? 'PASS' : 'FAIL',
    severity: unavailable ? 'INFO' : title ? 'INFO' : 'HIGH',
    failureClass: !unavailable && !title ? 'SEO_IMPLEMENTATION' : null,
    reason: unavailable ? 'HTML or success status was absent.' : null,
    rule: title || unavailable ? 'title' : 'missing-title',
  });
}

function descriptionCase(next: (topic: SeoTopic) => string, page: ProfessionalPage): SeoTestCase {
  const signals = signalsOf(page);
  const text = signals?.metaDescription?.trim() ?? '';
  const unavailable = !signals || (page.status != null && page.status >= 400);
  return make(next, 'meta-descriptions', {
    category: 'on-page-seo',
    pageUrl: page.url,
    requirement: 'Meta description is observed. Absence is a snippet-quality finding, not a ranking guarantee.',
    objective: 'Observe meta name=description.',
    preconditions: 'HTML available.',
    method: 'Parse the meta description.',
    expected: 'Non-empty meta description',
    actual: unavailable ? 'Not read.' : text || '(absent)',
    status: unavailable ? (page.status != null && page.status >= 400 ? 'NOT_APPLICABLE' : 'BLOCKED') : text ? 'PASS' : 'FAIL',
    severity: unavailable || text ? 'INFO' : 'MEDIUM',
    failureClass: !unavailable && !text ? 'CONTENT' : null,
    reason: null,
    rule: text || unavailable ? 'meta-description' : 'missing-meta-description',
  });
}

function headingCase(next: (topic: SeoTopic) => string, page: ProfessionalPage): SeoTestCase {
  const signals = signalsOf(page);
  const unavailable = !signals || (page.status != null && page.status >= 400);
  const count = signals?.h1s.length ?? 0;
  let status: SeoTestCase['status'] = 'PASS';
  let actual = `${count} h1`;
  if (unavailable) {
    status = page.status != null && page.status >= 400 ? 'NOT_APPLICABLE' : 'BLOCKED';
    actual = 'Headings were not read.';
  } else if (count === 0) {
    status = 'WARNING';
    actual = '0 h1. Exactly one H1 is not required.';
  } else if (count > 1) {
    status = 'WARNING';
    actual = `${count} h1 elements. Exactly one H1 is not required.`;
  }
  return make(next, 'headings', {
    category: 'on-page-seo',
    pageUrl: page.url,
    requirement: 'Headings are observed. Exactly one H1 is not a hard requirement.',
    objective: 'Count H1 elements in the fetched or rendered DOM.',
    preconditions: 'HTML available.',
    method: 'Count h1 elements with text.',
    expected: 'Heading structure recorded; zero or many H1s are warnings, not automatic failures',
    actual,
    status,
    severity: status === 'WARNING' ? 'LOW' : 'INFO',
    failureClass: null,
    reason: null,
    rule: count === 0 ? 'missing-h1' : count > 1 ? 'multiple-h1' : 'h1',
  });
}

function indexingCase(next: (topic: SeoTopic) => string, page: ProfessionalPage): SeoTestCase {
  const signals = signalsOf(page);
  const header = xRobots(page.headers);
  const meta = signals?.robotsMeta ?? null;
  const googlebot = signals?.googlebotMeta ?? null;
  const combined = [meta, googlebot, header].filter(Boolean).join(' | ') || '(none)';
  const nofollowOnly = directiveBlob(meta).includes('nofollow') || directiveBlob(header).includes('nofollow');
  return make(next, 'indexing', {
    category: 'indexability',
    pageUrl: page.url,
    requirement: 'Meta robots and X-Robots-Tag are recorded. nofollow is not an indexability failure.',
    objective: 'Observe indexing directives.',
    preconditions: 'Headers and HTML when fetched.',
    method: 'Read meta robots, meta googlebot, and X-Robots-Tag.',
    expected: 'Directives recorded. noindex is not automatically a defect.',
    actual: `${combined}${nofollowOnly ? ' (nofollow observed; indexability judged separately)' : ''}`,
    status: signals || header ? 'NOTE' : page.status == null ? 'BLOCKED' : 'NOTE',
    severity: 'INFO',
    failureClass: null,
    reason: null,
    rule: 'indexing-directives',
  });
}

function imageCase(next: (topic: SeoTopic) => string, page: ProfessionalPage): SeoTestCase {
  const images = signalsOf(page)?.images ?? null;
  if (!images) {
    return make(next, 'image-seo', {
      category: 'image-seo',
      pageUrl: page.url,
      requirement: 'Image alt is judged from HTML, not from a decorative-vs-content guess.',
      objective: 'Inspect img alt, role, and aria-hidden.',
      preconditions: 'HTML available.',
      method: 'Parse img tags.',
      expected: 'Content images expose alt; empty alt is decorative',
      actual: 'Images were not parsed.',
      status: page.status != null && page.status >= 400 ? 'NOT_APPLICABLE' : 'BLOCKED',
      severity: 'INFO',
      failureClass: null,
      reason: 'HTML was not available.',
      rule: 'images',
    });
  }
  if (images.length === 0) {
    return make(next, 'image-seo', {
      category: 'image-seo',
      pageUrl: page.url,
      requirement: 'Image SEO applies when images are present.',
      objective: 'Count images.',
      preconditions: 'HTML parsed.',
      method: 'Parse img tags.',
      expected: 'No image finding when no images exist',
      actual: '0 images',
      status: 'NOT_APPLICABLE',
      severity: 'INFO',
      failureClass: null,
      reason: 'No images were present.',
      rule: 'images-none',
    });
  }
  const decorative = images.filter((image) => image.decorative).length;
  const missing = images.filter((image) => !image.decorative && !image.hasAlt);
  return make(next, 'image-seo', {
    category: 'image-seo',
    pageUrl: page.url,
    requirement: 'Content images have alt text. Empty alt and presentation roles are decorative and must not fail.',
    objective: 'Separate decorative images from images missing an alt attribute.',
    preconditions: 'HTML parsed.',
    method: 'Parse img alt, role, and aria-hidden.',
    expected: 'Non-decorative images have an alt attribute',
    actual: `${images.length} image(s); ${decorative} decorative; ${missing.length} content image(s) without alt.`,
    status: missing.length > 0 ? 'FAIL' : 'PASS',
    severity: missing.length > 0 ? 'MEDIUM' : 'INFO',
    failureClass: missing.length > 0 ? 'SEO_IMPLEMENTATION' : null,
    reason: null,
    rule: missing.length > 0 ? 'content-image-missing-alt' : 'images',
  });
}

function schemaCase(next: (topic: SeoTopic) => string, page: ProfessionalPage): SeoTestCase {
  const blocks = signalsOf(page)?.jsonLd ?? null;
  if (!blocks) {
    return make(next, 'structured-data', {
      category: 'structured-data',
      pageUrl: page.url,
      requirement: 'JSON-LD is parsed when present. A schema type is not forced.',
      objective: 'Validate JSON-LD syntax and record @type.',
      preconditions: 'HTML available.',
      method: 'Parse application/ld+json scripts.',
      expected: 'Valid JSON when a script exists; absence is not a failure',
      actual: 'Structured data was not parsed.',
      status: page.status != null && page.status >= 400 ? 'NOT_APPLICABLE' : 'NOT_TESTED',
      severity: 'INFO',
      failureClass: null,
      reason: 'HTML did not include a parseable body for JSON-LD.',
      rule: 'json-ld',
    });
  }
  if (blocks.length === 0) {
    return make(next, 'structured-data', {
      category: 'structured-data',
      pageUrl: page.url,
      requirement: 'Structured data is optional. Product schema is not required on non-product pages.',
      objective: 'Record whether JSON-LD exists.',
      preconditions: 'HTML parsed.',
      method: 'Search for application/ld+json.',
      expected: 'No failure when JSON-LD is absent',
      actual: 'No JSON-LD script. Rich results were not claimed.',
      status: 'NOTE',
      severity: 'INFO',
      failureClass: null,
      reason: null,
      rule: 'json-ld-absent',
    });
  }
  const invalid = blocks.filter((block) => !block.valid);
  const types = blocks.flatMap((block) => block.types);
  return make(next, 'structured-data', {
    category: 'structured-data',
    pageUrl: page.url,
    requirement: 'JSON-LD must be valid JSON. The type is recorded from the page. Rich results are not guaranteed.',
    objective: 'Parse JSON-LD and list @type values.',
    preconditions: 'JSON-LD script present.',
    method: 'JSON.parse each application/ld+json block.',
    expected: 'Valid JSON and an observed @type list',
    actual:
      invalid.length > 0
        ? `${invalid.length} invalid JSON-LD block(s): ${invalid.map((block) => block.error).join('; ')}`
        : `Valid JSON-LD. Types: ${types.length ? types.join(', ') : '(no @type)'}. Rich results not guaranteed.`,
    status: invalid.length > 0 ? 'FAIL' : 'PASS',
    severity: invalid.length > 0 ? 'HIGH' : 'INFO',
    failureClass: invalid.length > 0 ? 'SEO_IMPLEMENTATION' : null,
    reason: null,
    rule: invalid.length > 0 ? 'json-ld-invalid' : 'json-ld',
  });
}

function openGraphCase(next: (topic: SeoTopic) => string, page: ProfessionalPage): SeoTestCase {
  const signals = signalsOf(page);
  const og = signals?.openGraph;
  const twitter = signals?.twitter;
  const present = Boolean(og?.title || og?.description || twitter?.card || twitter?.title);
  return make(next, 'open-graph', {
    category: 'on-page-seo',
    pageUrl: page.url,
    requirement: 'Open Graph and Twitter cards are observations, not automatic critical failures.',
    objective: 'Record social meta tags when present.',
    preconditions: 'HTML available.',
    method: 'Parse og:* and twitter:* meta tags.',
    expected: 'Tags recorded; absence is a note',
    actual: signals
      ? `og:title=${og?.title ?? '(absent)'}; twitter:card=${twitter?.card ?? '(absent)'}`
      : 'Social tags were not parsed.',
    status: !signals ? 'NOT_TESTED' : present ? 'PASS' : 'NOTE',
    severity: 'INFO',
    failureClass: null,
    reason: null,
    rule: present ? 'open-graph' : 'missing-open-graph',
  });
}

function contentCase(next: (topic: SeoTopic) => string, page: ProfessionalPage): SeoTestCase {
  const signals = signalsOf(page);
  const words = signals?.wordCount ?? null;
  const text = signals ? `${words} visible words` : 'not measured';
  const thin = words != null && words < 20 && (page.status == null || page.status < 400);
  return make(next, 'content-signals', {
    category: 'content-signals',
    pageUrl: page.url,
    requirement: 'Record observable content signals only. Do not judge factual accuracy or manual quality.',
    objective: 'Count visible words after stripping script and style.',
    preconditions: 'HTML available.',
    method: 'Word count of visible text. Content QA results are correlated separately and not re-run.',
    expected: 'A word count. Very thin text is a warning, not a quality verdict.',
    actual: text,
    status: words == null ? 'NOT_TESTED' : thin ? 'WARNING' : 'NOTE',
    severity: thin ? 'LOW' : 'INFO',
    failureClass: thin ? 'CONTENT' : null,
    reason: words == null ? 'Visible text was not available.' : null,
    rule: 'content-word-count',
  });
}

function urlQualityCase(next: (topic: SeoTopic) => string, page: ProfessionalPage): SeoTestCase {
  let actual = page.url;
  let status: SeoTestCase['status'] = 'PASS';
  let severity: SeoTestCase['severity'] = 'INFO';
  try {
    const parsed = new URL(page.url);
    const params = [...parsed.searchParams.keys()];
    if (parsed.href.length > 200) {
      status = 'WARNING';
      severity = 'LOW';
      actual = `Length ${parsed.href.length}.`;
    } else if (params.length > 3) {
      status = 'WARNING';
      severity = 'LOW';
      actual = `${params.length} query parameters: ${params.join(', ')}.`;
    } else {
      actual = `Length ${parsed.href.length}; ${params.length} query parameter(s).`;
    }
  } catch {
    status = 'BLOCKED';
    actual = 'URL could not be parsed.';
  }
  return make(next, 'url-quality', {
    category: 'on-page-seo',
    pageUrl: page.url,
    requirement: 'Observe URL length and query parameters. Do not invent a trailing-slash or hostname policy.',
    objective: 'Record URL shape.',
    preconditions: 'Discovered URL.',
    method: 'Parse the URL.',
    expected: 'URL recorded',
    actual,
    status,
    severity,
    failureClass: null,
    reason: null,
    rule: 'url-quality',
  });
}

function jsCase(next: (topic: SeoTopic) => string, page: ProfessionalPage): SeoTestCase {
  if (page.browserError && !page.rendered && !page.initial) {
    return make(next, 'js-seo', {
      category: 'technical-seo',
      pageUrl: page.url,
      requirement: 'Compare initial HTML with rendered DOM when both exist.',
      objective: 'Browser-based JS SEO evidence.',
      preconditions: 'Playwright render and an HTTP HTML body.',
      method: 'Compare title, canonical, H1 count, and JSON-LD count.',
      expected: 'Both snapshots, labeled as browser evidence not Googlebot',
      actual: page.browserError,
      status: 'BLOCKED',
      severity: 'MEDIUM',
      failureClass: 'TEST_AUTOMATION',
      reason: page.browserError,
      rule: 'js-seo-blocked',
    });
  }
  if (!page.initial || !page.rendered) {
    return make(next, 'js-seo', {
      category: 'technical-seo',
      pageUrl: page.url,
      requirement: 'JS rendering differences are reported only when both snapshots exist.',
      objective: 'Avoid claiming Googlebot behavior.',
      preconditions: 'Initial HTML and a browser DOM.',
      method: 'Not compared.',
      expected: 'Both snapshots',
      actual: `initial=${page.initial ? 'yes' : 'no'}; rendered=${page.rendered ? 'yes' : 'no'}.${page.browserError ? ` Browser: ${page.browserError}` : ''}`,
      status: 'NOT_TESTED',
      severity: 'INFO',
      failureClass: null,
      reason: 'One side of the comparison was not collected. This is not an SEO defect.',
      rule: 'js-seo-not-tested',
    });
  }
  const diffs: string[] = [];
  if ((page.initial.title ?? '') !== (page.rendered.title ?? '')) diffs.push('title');
  if ((page.initial.canonical ?? '') !== (page.rendered.canonical ?? '')) diffs.push('canonical');
  if (page.initial.h1s.length !== page.rendered.h1s.length) diffs.push('h1 count');
  if (page.initial.jsonLd.length !== page.rendered.jsonLd.length) diffs.push('json-ld count');
  return make(next, 'js-seo', {
    category: 'technical-seo',
    pageUrl: page.url,
    requirement: 'Initial HTML and rendered DOM are compared as browser-based evidence, not Googlebot.',
    objective: 'See whether title, canonical, H1 count, or JSON-LD count change after render.',
    preconditions: 'HTTP HTML and a browser DOM (Playwright or discovery).',
    method: `Compare fields. Rendered source: ${page.rendered.source}.`,
    expected: 'Differences recorded when present; agreement is not a ranking claim',
    actual: diffs.length === 0 ? 'Observed fields agree between initial HTML and rendered DOM.' : `Differ: ${diffs.join(', ')}.`,
    status: diffs.length === 0 ? 'PASS' : 'WARNING',
    severity: diffs.length === 0 ? 'INFO' : 'MEDIUM',
    failureClass: diffs.length === 0 ? null : 'SEO_IMPLEMENTATION',
    reason: null,
    rule: diffs.length === 0 ? 'js-seo-agree' : 'js-seo-diff',
  });
}

function indexStatusCase(
  next: (topic: SeoTopic) => string,
  page: ProfessionalPage,
  row: SeoUrlInventoryRow
): SeoTestCase {
  const status =
    row.indexability === 'CONFLICTING_SIGNALS'
      ? 'FAIL'
      : row.indexability === 'UNKNOWN'
        ? 'UNKNOWN'
        : row.indexability === 'REQUIRES_REVIEW'
          ? 'REQUIRES_REVIEW'
          : row.indexability === 'INDEXABLE'
            ? 'PASS'
            : 'NOTE';
  return make(next, 'crawl-index', {
    category: 'indexability',
    pageUrl: page.url,
    requirement: 'Indexability is classified from observable signals and is not Google index status.',
    objective: 'Assign INDEXABLE, NON_INDEXABLE, BLOCKED, CONFLICTING_SIGNALS, REQUIRES_REVIEW, or UNKNOWN.',
    preconditions: 'Status, robots directives, canonical, and sitemap membership when known.',
    method: 'Rule classification. Every URL is not assumed to need indexing.',
    expected: 'A classified status with a reason',
    actual: `${row.indexability}. ${row.indexabilityNote}`,
    status,
    severity: status === 'FAIL' ? 'HIGH' : 'INFO',
    failureClass: status === 'FAIL' ? 'SEO_IMPLEMENTATION' : null,
    reason: row.indexability === 'UNKNOWN' ? row.indexabilityNote : null,
    rule: 'indexability',
  });
}

function crawlStatusCase(
  next: (topic: SeoTopic) => string,
  page: ProfessionalPage,
  row: SeoUrlInventoryRow
): SeoTestCase {
  return make(next, 'crawl-index', {
    category: 'crawlability',
    pageUrl: page.url,
    requirement: 'Crawlability is separate from indexability.',
    objective: 'Record whether robots.txt allows the path.',
    preconditions: 'robots.txt parsed when it was a robots document.',
    method: 'Match the URL path against User-agent: * allow/disallow.',
    expected: 'CRAWLABLE, BLOCKED_BY_ROBOTS, or UNKNOWN',
    actual: row.crawlability,
    status: row.crawlability === 'UNKNOWN' || row.crawlability === 'NOT_FETCHED' ? 'UNKNOWN' : 'NOTE',
    severity: 'INFO',
    failureClass: null,
    reason: row.crawlability === 'UNKNOWN' ? 'robots.txt rules were not available.' : null,
    rule: 'crawlability',
  });
}

function robotsCase(next: (topic: SeoTopic) => string, input: ProfessionalBuildInput): SeoTestCase {
  const robots = input.robots;
  if (robots.error || robots.status == null) {
    return make(next, 'robots', {
      category: 'crawlability',
      pageUrl: robots.url,
      requirement: 'robots.txt is fetched when the origin is known.',
      objective: 'Observe robots.txt without requiring the file.',
      preconditions: 'Origin GET.',
      method: 'GET /robots.txt',
      expected: 'A completed response',
      actual: robots.error ?? 'no status',
      status: 'BLOCKED',
      severity: 'MEDIUM',
      failureClass: 'NETWORK',
      reason: robots.error ?? 'no status',
      rule: 'robots-txt',
    });
  }
  if (robots.status === 404) {
    return make(next, 'robots', {
      category: 'crawlability',
      pageUrl: robots.url,
      requirement: 'A missing robots.txt is not an SEO defect.',
      objective: 'Record absence.',
      preconditions: 'GET /robots.txt',
      method: 'HTTP GET.',
      expected: '200 robots document or an allowed absence',
      actual: '404. Treated as allow-all, not FAIL.',
      status: 'NOT_APPLICABLE',
      severity: 'INFO',
      failureClass: null,
      reason: 'robots.txt is not required.',
      rule: 'robots-txt-absent',
    });
  }
  const html = /text\/html/i.test(robots.contentType) || /<html/i.test(robots.body.slice(0, 300));
  if (robots.status >= 500) {
    return make(next, 'robots', {
      category: 'crawlability',
      pageUrl: robots.url,
      requirement: 'robots.txt fetch completes.',
      objective: 'Do not convert a server error into an SEO implementation defect.',
      preconditions: 'GET /robots.txt',
      method: 'HTTP GET.',
      expected: 'A robots document or a clean absence',
      actual: `HTTP ${robots.status}`,
      status: 'BLOCKED',
      severity: 'MEDIUM',
      failureClass: 'ENVIRONMENT',
      reason: `HTTP ${robots.status}`,
      rule: 'robots-txt',
    });
  }
  if (html || !input.robotsKnown) {
    return make(next, 'robots', {
      category: 'crawlability',
      pageUrl: robots.url,
      requirement: 'A 200 robots URL should be a robots document, not an HTML fallback.',
      objective: 'Detect a mis-served robots.txt.',
      preconditions: 'GET /robots.txt returned a body.',
      method: 'Check content type and directive shape.',
      expected: 'User-agent / Disallow / Sitemap directives',
      actual: html ? `HTTP ${robots.status} HTML` : `HTTP ${robots.status} non-robots body`,
      status: 'FAIL',
      severity: 'MEDIUM',
      failureClass: 'SEO_IMPLEMENTATION',
      reason: null,
      rule: 'robots-txt-html',
    });
  }
  return make(next, 'robots', {
    category: 'crawlability',
    pageUrl: robots.url,
    requirement: 'robots.txt is readable when published.',
    objective: 'Confirm the body looks like robots.txt.',
    preconditions: 'GET /robots.txt',
    method: 'HTTP GET and directive parse.',
    expected: 'A robots document',
    actual: `HTTP ${robots.status}`,
    status: 'PASS',
    severity: 'INFO',
    failureClass: null,
    reason: null,
    rule: 'robots-txt',
  });
}

function sitemapCase(next: (topic: SeoTopic) => string, sitemap: SitemapProbe): SeoTestCase {
  const advertised = sitemap.source === 'robots';
  if (sitemap.error || sitemap.status == null) {
    return make(next, 'sitemap', {
      category: 'crawlability',
      pageUrl: sitemap.url,
      requirement: 'Sitemap URLs that are probed must return a result.',
      objective: 'Fetch the sitemap.',
      preconditions: sitemap.source,
      method: 'HTTP GET.',
      expected: 'A completed response',
      actual: sitemap.error ?? 'no status',
      status: 'BLOCKED',
      severity: 'MEDIUM',
      failureClass: 'NETWORK',
      reason: sitemap.error ?? 'no status',
      rule: 'sitemap',
    });
  }
  if (sitemap.status === 404) {
    return make(next, 'sitemap', {
      category: 'crawlability',
      pageUrl: sitemap.url,
      requirement: advertised
        ? 'A sitemap advertised in robots.txt must exist.'
        : 'A sitemap is not required at /sitemap.xml.',
      objective: 'Record sitemap availability without forcing one on every site.',
      preconditions: `Source: ${sitemap.source}`,
      method: 'HTTP GET.',
      expected: advertised ? '200 XML' : 'Absence allowed',
      actual: '404',
      status: advertised ? 'FAIL' : 'NOT_APPLICABLE',
      severity: advertised ? 'HIGH' : 'INFO',
      failureClass: advertised ? 'SEO_IMPLEMENTATION' : null,
      reason: advertised ? null : 'A sitemap is not required for every site.',
      rule: advertised ? 'sitemap-advertised-404' : 'sitemap-absent',
    });
  }
  const xml = /<urlset[\s>]|<sitemapindex[\s>]/i.test(sitemap.body);
  const html = /text\/html/i.test(sitemap.contentType) || /<html/i.test(sitemap.body.slice(0, 200));
  if (!xml) {
    return make(next, 'sitemap', {
      category: 'crawlability',
      pageUrl: sitemap.url,
      requirement: advertised ? 'An advertised sitemap returns XML.' : 'A well-known sitemap miss is not a defect.',
      objective: 'Check for urlset or sitemapindex.',
      preconditions: `HTTP ${sitemap.status}`,
      method: 'Body inspection.',
      expected: 'urlset or sitemapindex when the file is a sitemap',
      actual: html ? `HTTP ${sitemap.status} HTML` : `HTTP ${sitemap.status} non-sitemap body`,
      status: advertised ? 'FAIL' : 'NOT_APPLICABLE',
      severity: advertised ? 'MEDIUM' : 'INFO',
      failureClass: advertised ? 'SEO_IMPLEMENTATION' : null,
      reason: advertised ? null : 'No sitemap document was published at the well-known path.',
      rule: 'sitemap-body',
    });
  }
  return make(next, 'sitemap', {
    category: 'crawlability',
    pageUrl: sitemap.url,
    requirement: 'A fetched sitemap is XML.',
    objective: 'Confirm urlset or sitemapindex.',
    preconditions: `Source: ${sitemap.source}`,
    method: 'HTTP GET.',
    expected: 'XML sitemap',
    actual: `HTTP ${sitemap.status} sitemap XML`,
    status: 'PASS',
    severity: 'INFO',
    failureClass: null,
    reason: null,
    rule: 'sitemap',
  });
}

function htmlSitemapCase(next: (topic: SeoTopic) => string, input: ProfessionalBuildInput): SeoTestCase {
  return make(next, 'sitemap', {
    category: 'crawlability',
    pageUrl: input.target,
    requirement: 'An HTML sitemap is recorded only when one is discovered.',
    objective: 'Do not require an HTML sitemap.',
    preconditions: 'Bounded crawl.',
    method: 'Look for a sitemap-like path, title, or heading.',
    expected: 'Recorded when present',
    actual: input.htmlSitemapFound ? 'An HTML sitemap-like page was discovered.' : 'No HTML sitemap was discovered.',
    status: input.htmlSitemapFound ? 'NOTE' : 'NOT_APPLICABLE',
    severity: 'INFO',
    failureClass: null,
    reason: input.htmlSitemapFound ? null : 'An HTML sitemap is not required.',
    rule: 'html-sitemap',
  });
}

function hreflangCase(next: (topic: SeoTopic) => string, input: ProfessionalBuildInput): SeoTestCase {
  const discovered = input.pages.flatMap((page) => signalsOf(page)?.hreflang ?? []);
  if (!input.internationalConfigured && discovered.length === 0) {
    return make(next, 'hreflang', {
      category: 'international-seo',
      pageUrl: input.target,
      requirement: 'Hreflang runs only when multilingual behavior is discovered or configured.',
      objective: 'Avoid hreflang failures on single-language sites.',
      preconditions: 'seo.international or alternate hreflang links.',
      method: 'Scan crawled HTML for rel=alternate hreflang.',
      expected: 'NOT_APPLICABLE when no multilingual signal exists',
      actual: 'No hreflang links were discovered and seo.international is not set.',
      status: 'NOT_APPLICABLE',
      severity: 'INFO',
      failureClass: null,
      reason: 'Multilingual behavior was not discovered or configured.',
      rule: 'hreflang-not-applicable',
    });
  }
  const missingHref = discovered.filter((row) => !row.href || !row.lang);
  const crawled = new Set(input.pages.map((page) => page.url));
  const outside = discovered.filter((row) => {
    try {
      return !crawled.has(new URL(row.href, input.target).href);
    } catch {
      return true;
    }
  });
  return make(next, 'hreflang', {
    category: 'international-seo',
    pageUrl: input.target,
    requirement: 'When hreflang exists, lang and href are present. Return tags outside the crawl are not guessed.',
    objective: 'Validate discovered hreflang annotations only.',
    preconditions: 'Hreflang discovered or seo.international enabled.',
    method: 'Parse alternate links and compare targets with the bounded crawl.',
    expected: 'lang + href on each annotation; uncrawled targets stay NOT_TESTED rather than failed',
    actual: `${discovered.length} annotation(s); ${missingHref.length} incomplete; ${outside.length} target(s) outside the bounded crawl.`,
    status: discovered.length === 0 ? 'NOT_TESTED' : missingHref.length > 0 ? 'FAIL' : outside.length > 0 ? 'NOT_TESTED' : 'PASS',
    severity: missingHref.length > 0 ? 'MEDIUM' : 'INFO',
    failureClass: missingHref.length > 0 ? 'SEO_IMPLEMENTATION' : null,
    reason:
      discovered.length === 0
        ? 'seo.international is set but no hreflang annotations were found in the crawl.'
        : outside.length > 0
          ? 'Return tags on URLs outside the bounded crawl were not verified.'
          : null,
    rule: 'hreflang',
  });
}

function variantCase(next: (topic: SeoTopic) => string, variant: VariantProbe): SeoTestCase {
  let status: SeoTestCase['status'] = 'NOTE';
  let actual = variant.error ?? `HTTP ${variant.status ?? 'none'}`;
  if (variant.error || variant.status == null) {
    status = 'NOT_TESTED';
    actual = variant.error ?? 'no status';
  } else if (variant.status >= 300 && variant.status < 400) {
    actual = `HTTP ${variant.status} → ${variant.location ?? '(no location)'}. Preferred host, scheme, or slash was not invented.`;
  } else if (variant.status >= 200 && variant.status < 300) {
    status = 'REQUIRES_REVIEW';
    actual = `HTTP ${variant.status} without a redirect. Both forms responded. A preferred variant was not invented.`;
  } else {
    actual = `HTTP ${variant.status}. Not marked as a defect solely because it is non-200.`;
  }
  return make(next, 'url-quality', {
    category: 'technical-seo',
    pageUrl: variant.url,
    requirement: `Duplicate variant (${variant.label}) is observed. A preferred form is not invented.`,
    objective: 'See whether the variant redirects or also returns a document.',
    preconditions: 'One manual-redirect GET.',
    method: 'GET with redirect=manual.',
    expected: 'Status and location recorded',
    actual,
    status,
    severity: status === 'REQUIRES_REVIEW' ? 'LOW' : 'INFO',
    failureClass: null,
    reason: status === 'REQUIRES_REVIEW' ? 'Two live variants were observed and no canonical host policy is configured.' : null,
    rule: `variant-${variant.label}`,
  });
}

function linkingCase(
  next: (topic: SeoTopic) => string,
  input: ProfessionalBuildInput,
  inventory: SeoUrlInventoryRow[]
): SeoTestCase {
  const candidates = inventory.filter((row) => row.orphan === 'CANDIDATE');
  const unknown = inventory.filter((row) => row.orphan === 'UNKNOWN');
  let status: SeoTestCase['status'] = 'NOTE';
  let actual = 'No orphan candidates in the bounded crawl.';
  if (input.truncated || unknown.length > 0) {
    status = 'UNKNOWN';
    actual = `Crawl truncated=${input.truncated}. ${unknown.length} URL(s) have unknown inbound status. Orphans were not guessed.`;
  } else if (candidates.length > 0) {
    status = 'REQUIRES_REVIEW';
    actual = `${candidates.length} crawled URL(s) had no observed inbound internal link: ${candidates
      .map((row) => row.url)
      .slice(0, 8)
      .join(', ')}.`;
  }
  const internal = input.pages.reduce((sum, page) => sum + (signalsOf(page)?.internalLinkCount ?? 0), 0);
  const external = input.pages.reduce((sum, page) => sum + (signalsOf(page)?.externalLinkCount ?? 0), 0);
  return make(next, 'internal-linking', {
    category: 'internal-linking',
    pageUrl: input.target,
    requirement: 'Internal links are counted. Orphans are reported only when the crawl can see inbound links.',
    objective: 'Record link counts and orphan candidates.',
    preconditions: 'Same-origin crawl graph.',
    method: 'Count inbound discoveries and same-origin anchors. External links are counted, not failed.',
    expected: 'Counts plus orphan status UNKNOWN when the crawl is truncated',
    actual: `${actual} Internal anchors observed: ${internal}. External anchors observed: ${external}.`,
    status,
    severity: 'INFO',
    failureClass: null,
    reason: status === 'UNKNOWN' ? 'Bounded or truncated crawl cannot prove orphans.' : null,
    rule: 'internal-links',
  });
}

function cwvCase(next: (topic: SeoTopic) => string, input: ProfessionalBuildInput): SeoTestCase {
  const lighthouse = input.lighthouse;
  const ui = input.performanceUi;
  const pageLab = input.pages.find((page) => page.lcpMs != null || page.cls != null);
  if (lighthouse && (lighthouse.lcpMs != null || lighthouse.cls != null || lighthouse.inpMs != null)) {
    return make(next, 'cwv', {
      category: 'performance-page-experience',
      pageUrl: input.target,
      requirement: 'Core Web Vitals are consumed from the performance engine when that artifact exists.',
      objective: 'Record LCP, INP, and CLS without inventing a pass/fail threshold.',
      preconditions: lighthouse.source,
      method: 'Read the performance/Lighthouse artifact. This SEO run did not re-execute Lighthouse.',
      expected: 'Metrics labeled as lab or tool output, not field CrUX and not a ranking score',
      actual: `LCP=${lighthouse.lcpMs ?? 'NOT_AVAILABLE'}; INP=${lighthouse.inpMs ?? 'NOT_AVAILABLE'}; CLS=${lighthouse.cls ?? 'NOT_AVAILABLE'}. Source: ${lighthouse.source}.`,
      status: 'NOTE',
      severity: 'INFO',
      failureClass: null,
      reason: 'No CWV threshold is configured in this check, so the metrics were not marked PASS or FAIL.',
      rule: 'cwv-from-performance',
    });
  }
  if (ui && (ui.lcpMs != null || ui.cls != null)) {
    return make(next, 'cwv', {
      category: 'performance-page-experience',
      pageUrl: input.target,
      requirement: 'Use Playwright UI timings when Lighthouse CWV is absent.',
      objective: 'Record lab LCP/CLS and the INP limit.',
      preconditions: ui.source,
      method: 'Read reports/performance summary. INP is not measured there.',
      expected: 'Lab metrics with limits stated',
      actual: `LCP=${ui.lcpMs ?? 'NOT_AVAILABLE'}; CLS=${ui.cls ?? 'NOT_AVAILABLE'}; INP=NOT_TESTED (no interaction). Source: ${ui.source}.`,
      status: 'NOTE',
      severity: 'INFO',
      failureClass: null,
      reason: 'Playwright UI timing is not field Core Web Vitals.',
      rule: 'cwv-from-ui-timing',
    });
  }
  if (pageLab) {
    return make(next, 'cwv', {
      category: 'performance-page-experience',
      pageUrl: pageLab.url,
      requirement: 'When performance artifacts are absent, record what Playwright measured during SEO.',
      objective: 'Collect lab LCP/CLS only.',
      preconditions: 'Chromium visit of the seed page.',
      method: 'performance.getEntriesByType during the SEO browser visit. INP was not interacted.',
      expected: 'Lab LCP/CLS or an explicit limit',
      actual: `LCP=${pageLab.lcpMs ?? 'NOT_AVAILABLE'}; CLS=${pageLab.cls ?? 'NOT_AVAILABLE'}; INP=NOT_TESTED. Browser-lab only, not CrUX.`,
      status: 'NOTE',
      severity: 'INFO',
      failureClass: null,
      reason: 'INP requires a real interaction and was not tested. Official field CWV was not collected.',
      rule: 'cwv-playwright-lab',
    });
  }
  return make(next, 'cwv', {
    category: 'performance-page-experience',
    pageUrl: input.target,
    requirement: 'CWV is recorded from performance artifacts or a Playwright lab visit.',
    objective: 'Do not invent LCP, INP, or CLS.',
    preconditions: 'Performance summary or a browser visit.',
    method: 'Looked for Lighthouse, UI timing, and the SEO browser visit.',
    expected: 'Metrics or NOT_TESTED',
    actual: 'No LCP, INP, or CLS value was available.',
    status: 'NOT_TESTED',
    severity: 'INFO',
    failureClass: null,
    reason: 'Performance engine artifacts were absent and Playwright did not return timings.',
    rule: 'cwv-not-tested',
  });
}

function mobileCase(next: (topic: SeoTopic) => string, input: ProfessionalBuildInput): SeoTestCase {
  const seed = input.pages[0];
  const viewport = input.pages.map((page) => signalsOf(page)?.viewport).find((value) => value) ?? null;
  const overflow = seed?.mobileOverflow;
  if (!seed) {
    return make(next, 'mobile', {
      category: 'mobile-seo',
      pageUrl: input.target,
      requirement: 'Mobile viewport and overflow are checked on the seed page.',
      objective: 'Observe viewport meta and horizontal overflow.',
      preconditions: 'A crawled page.',
      method: 'Not run.',
      expected: 'Viewport meta and a mobile layout observation',
      actual: 'No page was available.',
      status: 'BLOCKED',
      severity: 'MEDIUM',
      failureClass: 'UNKNOWN',
      reason: 'No page was crawled.',
      rule: 'mobile',
    });
  }
  if (!viewport && overflow == null) {
    return make(next, 'mobile', {
      category: 'mobile-seo',
      pageUrl: seed.url,
      requirement: 'Mobile viewport meta is observed. Overflow needs a browser measurement.',
      objective: 'Record viewport and overflow without guessing.',
      preconditions: 'HTML and a mobile viewport visit.',
      method: 'Parse viewport meta. Measure scrollWidth in a 390px viewport when Playwright runs.',
      expected: 'Viewport present; overflow measured or NOT_TESTED',
      actual: 'Viewport meta was absent and overflow was not measured.',
      status: 'WARNING',
      severity: 'MEDIUM',
      failureClass: 'SEO_IMPLEMENTATION',
      reason: seed.browserError,
      rule: 'mobile-viewport-missing',
    });
  }
  const overflowText =
    overflow == null ? 'Overflow was NOT_TESTED (no mobile browser measurement).' : overflow ? 'Horizontal overflow observed.' : 'No horizontal overflow observed at 390px.';
  const missingViewport = !viewport;
  return make(next, 'mobile', {
    category: 'mobile-seo',
    pageUrl: seed.url,
    requirement: 'A viewport meta is present for mobile. Overflow is an observation from this browser.',
    objective: 'Check viewport and one mobile layout.',
    preconditions: 'Seed page HTML. Mobile check uses a 390x844 viewport when Playwright is available.',
    method: 'Parse meta viewport. Compare scrollWidth and clientWidth when a mobile visit ran.',
    expected: 'Viewport meta present; overflow recorded or explicitly not tested',
    actual: `viewport=${viewport ?? '(absent)'}. ${overflowText}`,
    status: missingViewport || overflow === true ? 'WARNING' : overflow == null ? 'NOTE' : 'PASS',
    severity: missingViewport || overflow === true ? 'MEDIUM' : 'INFO',
    failureClass: null,
    reason: overflow == null ? 'Overflow was not measured in a mobile viewport.' : null,
    rule: 'mobile-viewport',
  });
}

function correlationCase(
  next: (topic: SeoTopic) => string,
  kind: 'accessibility' | 'content' | 'performance',
  row: { available: boolean; path: string; status: string | null; failCount?: number | null },
  target: string
): SeoTestCase {
  const topic: SeoTopic = kind === 'performance' ? 'cwv' : 'content-signals';
  const category = kind === 'performance' ? 'performance-page-experience' : 'content-signals';
  return make(next, topic, {
    category,
    pageUrl: target,
    requirement: `${kind} results are referenced, not re-executed, by SEO QA.`,
    objective: 'Point at the existing engine artifact when this execution produced one.',
    preconditions: `reports artifact ${row.path}`,
    method: 'Read the existing summary. No accessibility, content, or performance checks were duplicated.',
    expected: 'A reference, or NOT_TESTED when that engine did not run in this execution',
    actual: row.available
      ? `Referenced ${row.path}. Status ${row.status ?? 'RECORDED'}. Fail count ${row.failCount ?? 'not recorded'}.`
      : `${row.path} was not present. Those checks were not invented.`,
    status: row.available ? 'NOTE' : 'NOT_TESTED',
    severity: 'INFO',
    failureClass: null,
    reason: row.available ? null : `${kind} results were not part of this execution.`,
    rule: `correlation-${kind}`,
  });
}
