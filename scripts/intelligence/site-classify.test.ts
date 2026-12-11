import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DiscoveryResult, DiscoveredPage } from '../discovery/types';
import type { PageMap, PageMapEntry } from '../discovery/page-map';
import type { UiElementRecord } from '../discovery/ui-scan';
import type { UiInventory } from '../discovery/ui-scan';
import { emptyIntelligenceArtifacts, type IntelligenceArtifacts } from './load-artifacts';
import { classifyWebsite } from './site-classify';
import { SITE_CLASSIFICATION_SCHEMA } from './site-classification-types';

const NOW = '2026-10-09T18:00:00.000Z';

function page(url: string, title: string, extras: Partial<DiscoveredPage> = {}): DiscoveredPage {
  return {
    url,
    status: 200,
    ok: true,
    title,
    h1s: extras.h1s ?? [title],
    formCount: extras.formCount ?? 0,
    linkCount: extras.linkCount ?? 0,
    consoleErrors: [],
    failedRequests: [],
    depth: extras.depth ?? 1,
    metaDescription: extras.metaDescription ?? null,
    canonicalUrl: null,
    robotsMeta: extras.robotsMeta ?? null,
    ogTitle: extras.ogTitle ?? null,
    ogDescription: null,
    ogImage: null,
    totalImages: 0,
    imagesWithoutAlt: 0,
    outboundLinks: extras.outboundLinks,
    access: extras.access ?? 'public',
    authDiscovery: extras.authDiscovery,
    ...extras,
  };
}

function mapEntry(url: string, title: string, route?: string): PageMapEntry {
  let path = route;
  if (!path) {
    try {
      const parsed = new URL(url);
      path = `${parsed.pathname}${parsed.search}` || '/';
    } catch {
      path = url;
    }
  }
  return {
    url,
    route: path,
    title,
    status: 200,
    ok: true,
    depth: 0,
    h1s: [title],
    applicableTestTypes: ['page-sanity'],
    access: 'public',
  };
}

function pageMap(seedUrl: string, pages: DiscoveredPage[]): PageMap {
  return {
    generatedAt: NOW,
    seedUrl,
    scopeHost: new URL(seedUrl).host,
    truncated: false,
    pages: pages.map((row) => mapEntry(row.url, row.title)),
    routes: pages.map((row) => ({
      path: mapEntry(row.url, row.title).route,
      url: row.url,
      title: row.title,
      source: 'crawl' as const,
    })),
    navigation: pages.flatMap((row) =>
      (row.outboundLinks ?? []).map((link) => ({
        from: row.url,
        to: link.href,
        linkText: link.text,
        inScope: true,
        applicableTestTypes: ['broken-link', 'page-sanity'] as PageMapEntry['applicableTestTypes'],
        potentialAction: 'navigate',
      }))
    ),
    skippedByScope: [],
    categoryStatus: [],
  };
}

function discovery(seedUrl: string, pages: DiscoveredPage[]): DiscoveryResult {
  return {
    seedUrl,
    scopeHost: new URL(seedUrl).host,
    crawledAt: NOW,
    pages,
    skippedByScope: [],
    pagesDiscoveredRaw: pages.length,
    pagesDiscoveredUnique: pages.length,
    truncated: false,
  };
}

function ui(seedUrl: string, elements: UiElementRecord[]): UiInventory {
  return {
    generatedAt: NOW,
    seedUrl,
    pagesScanned: new Set(elements.map((el) => el.page)).size,
    elements,
    categoryStatus: [],
  };
}

function el(pageUrl: string, id: string, extras: Partial<UiElementRecord> = {}): UiElementRecord {
  return {
    page: pageUrl,
    elementId: id,
    elementType: extras.elementType ?? 'button',
    locator: extras.locator ?? `#${id}`,
    locatorCandidates: extras.locatorCandidates ?? [`#${id}`],
    accessibleName: extras.accessibleName ?? null,
    visible: true,
    enabled: true,
    required: false,
    interactive: true,
    potentialAction: 'observe',
    applicableTestTypes: ['visibility'],
    discoveryStatus: 'DISCOVERED',
    evidence: extras.evidence ?? 'test',
    ...extras,
  };
}

function artifacts(seedUrl: string, pages: DiscoveredPage[], elements: UiElementRecord[] = []): IntelligenceArtifacts {
  return {
    ...emptyIntelligenceArtifacts(),
    discovery: discovery(seedUrl, pages),
    pageMap: pageMap(seedUrl, pages),
    uiInventory: ui(seedUrl, elements),
  };
}

const LOGIN_AUTH = {
  url: 'https://shop.test/login',
  route: '/login',
  authentication: 'PUBLIC' as const,
  pageType: 'LOGIN_PAGE' as const,
  evidence: {
    passwordInput: true,
    usernameInput: true,
    emailInput: false,
    loginOrSignInButton: true,
    submitButton: true,
    rememberMe: false,
    forgotPasswordLink: false,
    accountOrProfileControl: false,
    logoutOrSignOutControl: false,
    loginFormObserved: true,
    likelyLoginRoute: true,
    gatedMessagePresent: false,
  },
  reason: 'login form observed',
};

describe('classifyWebsite', () => {
  it('returns UNKNOWN with MISSING completeness when no pages exist', () => {
    const result = classifyWebsite(emptyIntelligenceArtifacts(), { now: NOW });
    assert.equal(result.schema, SITE_CLASSIFICATION_SCHEMA);
    assert.equal(result.version, 1);
    assert.equal(result.primaryType, 'UNKNOWN');
    assert.equal(result.completeness, 'MISSING');
    assert.equal(result.aiUsed, false);
    assert.equal(result.confidence, 0);
    assert.ok(result.features.some((row) => row.status === 'NOT_FOUND'));
  });

  it('does not classify ECOMMERCE from a shop domain or homepage title alone', () => {
    const result = classifyWebsite(
      artifacts('https://shop.example.com/', [page('https://shop.example.com/', 'Shop — Best Deals')]),
      { now: NOW }
    );
    assert.notEqual(result.primaryType, 'ECOMMERCE');
    assert.equal(result.primaryType, 'UNKNOWN');
    assert.ok(result.features.some((row) => row.feature === 'domain_name' && row.status === 'NOT_TESTED'));
    assert.ok(result.features.some((row) => row.feature === 'homepage_title' && row.status === 'INFERRED'));
  });

  it('classifies a clear ecommerce catalog from cart, prices, and product cards', () => {
    const seed = 'https://store.test/';
    const pages = [
      page(seed, 'Home', { depth: 0, outboundLinks: [{ href: `${seed}products`, text: 'Products' }] }),
      page(`${seed}products`, 'Products', {
        h1s: ['Catalog'],
        outboundLinks: [
          { href: `${seed}products/a`, text: 'Widget A $19.00' },
          { href: `${seed}cart`, text: 'Cart' },
        ],
      }),
      page(`${seed}products/a`, 'Widget A', { h1s: ['Widget A'], metaDescription: 'Buy Widget A for $19.00 USD' }),
      page(`${seed}cart`, 'Cart'),
      page(`${seed}checkout`, 'Checkout'),
    ];
    const elements = [
      el(`${seed}products`, 'add-1', { accessibleName: 'Add to cart', elementType: 'button' }),
      el(`${seed}products`, 'card-1', { elementType: 'card', accessibleName: 'Widget A $19.00' }),
      el(`${seed}products`, 'card-2', { elementType: 'card', accessibleName: 'Widget B $24.00' }),
    ];
    const result = classifyWebsite(artifacts(seed, pages, elements), { now: NOW });
    assert.equal(result.primaryType, 'ECOMMERCE');
    assert.ok(result.confidence >= 0.4);
    assert.equal(result.features.find((row) => row.feature === 'payment_processing_active')?.status, 'NOT_TESTED');
    assert.equal(result.method, 'deterministic-rules');
    assert.equal(result.aiUsed, false);
  });

  it('does not treat a checkout page as active payment processing', () => {
    const seed = 'https://store.test/';
    const result = classifyWebsite(
      artifacts(seed, [page(seed, 'Home'), page(`${seed}checkout`, 'Checkout')], [
        el(`${seed}checkout`, 'pay', { accessibleName: 'Checkout', elementType: 'button' }),
      ]),
      { now: NOW }
    );
    assert.equal(result.features.find((row) => row.feature === 'payment_processing_active')?.status, 'NOT_TESTED');
    assert.notEqual(result.primaryType, 'FINANCIAL_TRANSACTIONAL');
  });

  it('does not claim site-wide authentication because a login page exists', () => {
    const seed = 'https://app.test/';
    const result = classifyWebsite(
      artifacts(seed, [
        page(seed, 'Marketing Home', { access: 'public', depth: 0 }),
        page(`${seed}login`, 'Sign in', { authDiscovery: { ...LOGIN_AUTH, url: `${seed}login` } }),
      ]),
      { now: NOW }
    );
    const sitewide = result.features.find((row) => row.feature === 'site_wide_authentication');
    assert.equal(sitewide?.status, 'NOT_FOUND');
    assert.ok(result.uncertainty.some((row) => /login/i.test(row)));
  });

  it('classifies a corporate informational site from about/contact/services evidence', () => {
    const seed = 'https://acme.test/';
    const result = classifyWebsite(
      artifacts(seed, [
        page(seed, 'Acme', { depth: 0 }),
        page(`${seed}about`, 'About Acme', { h1s: ['About the company'] }),
        page(`${seed}contact`, 'Contact', { h1s: ['Contact us'] }),
        page(`${seed}services`, 'Services', { h1s: ['What we do'] }),
        page(`${seed}careers`, 'Careers'),
      ]),
      { now: NOW }
    );
    assert.equal(result.primaryType, 'CORPORATE_INFORMATIONAL');
    assert.ok(result.confidence >= 0.4);
  });

  it('classifies a hybrid shop-plus-blog when both clusters are independently observed', () => {
    const seed = 'https://hybrid.test/';
    const pages = [
      page(seed, 'Home', { depth: 0 }),
      page(`${seed}products`, 'Products', {
        outboundLinks: [{ href: `${seed}products/a`, text: 'Lamp $40.00' }],
      }),
      page(`${seed}products/a`, 'Lamp', { metaDescription: 'Lamp 40.00 USD' }),
      page(`${seed}cart`, 'Cart'),
      page(`${seed}blog`, 'Blog'),
      page(`${seed}blog/launch`, 'Launch notes', { h1s: ['Posted on 9 Oct', 'By author'] }),
    ];
    const elements = [
      el(`${seed}products`, 'add', { accessibleName: 'Add to cart', elementType: 'button' }),
      el(`${seed}products`, 'card', { elementType: 'card', accessibleName: 'Lamp $40.00' }),
    ];
    const result = classifyWebsite(artifacts(seed, pages, elements), { now: NOW });
    assert.equal(result.primaryType, 'HYBRID');
    assert.ok(result.secondaryTypes.includes('ECOMMERCE'));
    assert.ok(result.secondaryTypes.includes('BLOG_PUBLISHING'));
  });

  it('classifies SaaS from dashboard routes plus login, not from a marketing login alone', () => {
    const seed = 'https://saas.test/';
    const marketingOnly = classifyWebsite(
      artifacts(seed, [
        page(seed, 'SaaS Marketing'),
        page(`${seed}login`, 'Login', { authDiscovery: { ...LOGIN_AUTH, url: `${seed}login` } }),
      ]),
      { now: NOW }
    );
    assert.notEqual(marketingOnly.primaryType, 'SAAS_WEB_APPLICATION');

    const withApp = classifyWebsite(
      artifacts(
        seed,
        [
          page(seed, 'SaaS Marketing'),
          page(`${seed}login`, 'Login', { authDiscovery: { ...LOGIN_AUTH, url: `${seed}login` } }),
          page(`${seed}dashboard`, 'Dashboard', { access: 'gated', gatedReason: 'session' }),
          page(`${seed}settings`, 'Account settings', { access: 'gated' }),
        ],
        [el(`${seed}dashboard`, 'ws', { accessibleName: 'Workspace', elementType: 'button' })]
      ),
      { now: NOW }
    );
    assert.equal(withApp.primaryType, 'SAAS_WEB_APPLICATION');
  });

  it('classifies booking when date controls and reservation routes appear together', () => {
    const seed = 'https://stay.test/';
    const result = classifyWebsite(
      artifacts(
        seed,
        [page(seed, 'Stay'), page(`${seed}booking`, 'Booking'), page(`${seed}availability`, 'Availability')],
        [
          el(`${seed}booking`, 'in', {
            elementType: 'input',
            inputType: 'date',
            elementKind: 'date-input',
            accessibleName: 'Check-in',
          }),
          el(`${seed}booking`, 'book', { accessibleName: 'Reserve', elementType: 'button' }),
        ]
      ),
      { now: NOW }
    );
    assert.equal(result.primaryType, 'BOOKING_RESERVATION');
  });

  it('leaves ambiguous keyword-only sites UNKNOWN', () => {
    const seed = 'https://health.example.com/';
    const result = classifyWebsite(artifacts(seed, [page(seed, 'Health'), page(`${seed}about`, 'About')]), { now: NOW });
    assert.equal(result.primaryType, 'UNKNOWN');
    assert.ok(!['ECOMMERCE', 'HEALTHCARE_PORTAL', 'FINANCIAL_TRANSACTIONAL'].includes(result.primaryType));
  });

  it('records optional AI annotations without letting AI replace OBSERVED primary types', () => {
    const seed = 'https://store.test/';
    const pages = [
      page(seed, 'Home'),
      page(`${seed}products`, 'Products', {
        outboundLinks: [
          { href: `${seed}products/a`, text: 'A $10.00' },
          { href: `${seed}products/b`, text: 'B $12.00' },
        ],
      }),
      page(`${seed}products/a`, 'A', { metaDescription: 'A 10.00 USD' }),
      page(`${seed}cart`, 'Cart'),
    ];
    const elements = [
      el(`${seed}products`, 'add', { accessibleName: 'Add to cart', elementType: 'button' }),
      el(`${seed}products`, 'card', { elementType: 'card', accessibleName: 'A $10.00' }),
    ];
    const result = classifyWebsite(artifacts(seed, pages, elements), {
      now: NOW,
      ai: { annotate: () => ['might also be a marketplace'] },
    });
    assert.equal(result.primaryType, 'ECOMMERCE');
    assert.equal(result.aiUsed, true);
    assert.equal(result.aiStatus, 'INFERRED');
    assert.ok(result.uncertainty.some((row) => /AI annotation/i.test(row)));
  });
});
