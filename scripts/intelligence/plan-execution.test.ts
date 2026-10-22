import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DiscoveryResult, DiscoveredPage } from '../discovery/types';
import type { PageMap, PageMapEntry } from '../discovery/page-map';
import type { UiElementRecord, UiInventory } from '../discovery/ui-scan';
import { emptyIntelligenceArtifacts, type IntelligenceArtifacts } from './load-artifacts';
import { QA_MODULE_REGISTRY } from './module-registry';
import { defaultPlanContext, planQaStrategy, type PlanExecutionContext } from './plan-execution';
import { QA_STRATEGY_PLAN_SCHEMA } from './plan-execution-types';
import { classifyWebsite } from './site-classify';
import {
  SITE_CLASSIFICATION_LIMITATIONS,
  SITE_CLASSIFICATION_SCHEMA,
  type ClassificationEvidence,
  type SiteClassification,
  type SiteType,
} from './site-classification-types';

const NOW = '2026-10-09T19:00:00.000Z';

const BASELINE_IDS = [
  'preflight',
  'discovery',
  'inventory',
  'functional-ui',
  'link-navigation',
  'responsive',
  'visual',
  'cross-browser',
  'accessibility',
  'seo',
  'content',
  'security',
  'performance',
  'failure-analysis',
  'retest',
  'coverage',
  'reporting-allure',
  'reporting-final',
] as const;

const READY: PlanExecutionContext = {
  websiteUrlPresent: true,
  apiUrlPresent: false,
  credentialsPresent: false,
  authorizeHeavy: false,
  authorizePayments: false,
  documentedWorkflows: false,
  discoveryArtifactsPresent: true,
};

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

function mapEntry(url: string, title: string): PageMapEntry {
  let path = url;
  try {
    const parsed = new URL(url);
    path = `${parsed.pathname}${parsed.search}` || '/';
  } catch {
    path = url;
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
    navigation: [],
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
  url: 'https://app.test/login',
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

function feat(
  id: string,
  feature: string,
  status: ClassificationEvidence['status'],
  detail = 'test'
): ClassificationEvidence {
  return { id, feature, status, detail, sources: [] };
}

function classification(partial: Partial<SiteClassification> & { primaryType: SiteType }): SiteClassification {
  return {
    schema: SITE_CLASSIFICATION_SCHEMA,
    version: 1,
    generatedAt: NOW,
    seedUrl: 'https://example.test/',
    method: 'deterministic-rules',
    aiUsed: false,
    aiStatus: 'NOT_TESTED',
    secondaryTypes: [],
    confidence: partial.primaryType === 'UNKNOWN' ? 0 : 0.84,
    confidenceBand: partial.primaryType === 'UNKNOWN' ? 'none' : 'high',
    alternatives: [],
    features: [],
    uncertainty: [],
    limitations: [...SITE_CLASSIFICATION_LIMITATIONS],
    completeness: 'COMPLETE',
    ...partial,
  };
}

function planOf(site: SiteClassification, ctx: Partial<PlanExecutionContext> = {}) {
  return planQaStrategy({
    classification: site,
    now: NOW,
    ...READY,
    ...ctx,
  });
}

function decision(plan: ReturnType<typeof planQaStrategy>, id: string) {
  const row = plan.decisions.find((item) => item.id === id);
  assert.ok(row, `missing decision ${id}`);
  return row;
}

describe('QA module registry', () => {
  it('declares every baseline and named conditional module', () => {
    const ids = new Set(QA_MODULE_REGISTRY.map((row) => row.id));
    for (const id of BASELINE_IDS) {
      assert.ok(ids.has(id), id);
    }
    for (const id of [
      'product-catalog',
      'product-search',
      'product-variants',
      'cart',
      'pricing-discounts',
      'checkout',
      'orders',
      'payment-sandbox',
      'authentication',
      'roles-permissions',
      'dashboards',
      'workflows',
      'api-ui-correlation',
      'session-lifecycle',
      'availability',
      'date-selection',
      'reservations',
      'cancellation-workflows',
      'articles',
      'categories',
      'author-information',
      'publishing-metadata',
      'structured-data',
    ]) {
      assert.ok(ids.has(id), id);
    }
    for (const row of QA_MODULE_REGISTRY) {
      assert.ok(row.purpose);
      assert.ok(row.outputContract);
      for (const dep of row.executionDependencies) {
        assert.ok(ids.has(dep), `${row.id} depends on unknown ${dep}`);
      }
    }
  });
});

describe('planQaStrategy', () => {
  it('plans conservative baseline for UNKNOWN / missing artifacts and does not invent results', () => {
    const site = classifyWebsite(emptyIntelligenceArtifacts(), { now: NOW });
    const plan = planOf(site, { ...defaultPlanContext() });
    assert.equal(plan.schema, QA_STRATEGY_PLAN_SCHEMA);
    assert.equal(plan.classification.primaryType, 'UNKNOWN');
    assert.ok(decision(plan, 'preflight').decision === 'SELECTED');
    assert.ok(decision(plan, 'coverage').decision === 'SELECTED');
    assert.ok(decision(plan, 'reporting-final').decision === 'SELECTED');
    assert.equal(decision(plan, 'discovery').decision, 'REQUIRES_CONFIGURATION');
    assert.equal(decision(plan, 'cart').decision, 'NOT_APPLICABLE');
    assert.equal(decision(plan, 'authentication').decision, 'NOT_APPLICABLE');
    assert.ok(plan.selected.every((row) => BASELINE_IDS.includes(row.id as (typeof BASELINE_IDS)[number])));
    assert.ok(plan.decisions.every((row) => row.reason.length > 0 && row.evidenceRefs.length > 0));
    assert.match(plan.note, /not test results/i);
    assert.ok(plan.unresolvedUncertainties.some((row) => /manual review/i.test(row)));
  });

  it('never marks baseline coverage or reporting NOT_APPLICABLE', () => {
    const plan = planOf(classification({ primaryType: 'UNKNOWN', completeness: 'MISSING', seedUrl: null }));
    for (const id of ['coverage', 'reporting-allure', 'reporting-final', 'failure-analysis', 'retest']) {
      assert.notEqual(decision(plan, id).decision, 'NOT_APPLICABLE');
      assert.notEqual(decision(plan, id).decision, 'NOT_TESTED');
    }
  });

  it('selects ecommerce capabilities from OBSERVED features and does not treat checkout as payments', () => {
    const seed = 'https://store.test/';
    const site = classifyWebsite(
      artifacts(
        seed,
        [
          page(seed, 'Home', { depth: 0 }),
          page(`${seed}products`, 'Products', {
            outboundLinks: [
              { href: `${seed}products/a`, text: 'Widget A $19.00' },
              { href: `${seed}cart`, text: 'Cart' },
            ],
          }),
          page(`${seed}products/a`, 'Widget A', { metaDescription: 'Buy Widget A for $19.00 USD' }),
          page(`${seed}cart`, 'Cart'),
          page(`${seed}checkout`, 'Checkout'),
        ],
        [
          el(`${seed}products`, 'add-1', { accessibleName: 'Add to cart', elementType: 'button' }),
          el(`${seed}products`, 'card-1', { elementType: 'card', accessibleName: 'Widget A $19.00' }),
          el(`${seed}products`, 'card-2', { elementType: 'card', accessibleName: 'Widget B $24.00' }),
        ]
      ),
      { now: NOW }
    );
    assert.equal(site.primaryType, 'ECOMMERCE');
    const plan = planOf(site);
    assert.equal(decision(plan, 'functional-ui').decision, 'SELECTED');
    assert.equal(decision(plan, 'cart').decision, 'NOT_TESTED');
    assert.equal(decision(plan, 'product-catalog').decision, 'NOT_TESTED');
    assert.equal(decision(plan, 'checkout').decision, 'NOT_TESTED');
    assert.equal(decision(plan, 'payment-sandbox').decision, 'NOT_TESTED');
    assert.notEqual(decision(plan, 'payment-sandbox').decision, 'SELECTED');
    assert.match(decision(plan, 'payment-sandbox').reason, /not OBSERVED|NOT_TESTED|type/i);
    assert.ok(plan.executionOrder.includes('preflight'));
    assert.ok(plan.executionOrder.indexOf('preflight') < plan.executionOrder.indexOf('discovery'));
  });

  it('does not select cart/checkout from ecommerce type when cart evidence is NOT_FOUND', () => {
    const site = classification({
      primaryType: 'ECOMMERCE',
      features: [
        feat('cards', 'product_cards', 'OBSERVED'),
        feat('price', 'price_patterns', 'OBSERVED'),
        feat('cart', 'cart_checkout_indicators', 'NOT_FOUND'),
        feat('pay', 'payment_processing_active', 'NOT_TESTED'),
      ],
    });
    const plan = planOf(site);
    assert.equal(decision(plan, 'product-catalog').decision, 'NOT_TESTED');
    assert.equal(decision(plan, 'cart').decision, 'NOT_APPLICABLE');
    assert.equal(decision(plan, 'checkout').decision, 'NOT_APPLICABLE');
    assert.match(decision(plan, 'cart').reason, /NOT_FOUND|contradict/i);
  });

  it('does not select payment tests from ecommerce type without payment capability, sandbox, and authorization', () => {
    const site = classification({
      primaryType: 'ECOMMERCE',
      features: [
        feat('cards', 'product_cards', 'OBSERVED'),
        feat('price', 'price_patterns', 'OBSERVED'),
        feat('cart', 'cart_checkout_indicators', 'OBSERVED'),
        feat('pay', 'payment_processing_active', 'NOT_FOUND'),
      ],
    });
    const unauthorized = planOf(site, { authorizePayments: false });
    assert.equal(decision(unauthorized, 'payment-sandbox').decision, 'NOT_APPLICABLE');
    assert.notEqual(decision(unauthorized, 'payment-sandbox').decision, 'SELECTED');
    assert.equal(decision(unauthorized, 'payment-sandbox').gate, 'capability');
    assert.match(decision(unauthorized, 'payment-sandbox').reason, /NOT_FOUND|type|applicable/i);
    const authorizedWithoutCapability = planOf(site, { authorizePayments: true });
    assert.equal(decision(authorizedWithoutCapability, 'payment-sandbox').decision, 'NOT_APPLICABLE');
    const observedButBlocked = planOf(
      classification({
        primaryType: 'ECOMMERCE',
        features: [
          feat('cards', 'product_cards', 'OBSERVED'),
          feat('pay', 'payment_processing_active', 'OBSERVED'),
        ],
      }),
      { authorizePayments: false }
    );
    assert.equal(decision(observedButBlocked, 'payment-sandbox').decision, 'BLOCKED');
    assert.equal(decision(observedButBlocked, 'payment-sandbox').gate, 'safety');
    assert.notEqual(decision(observedButBlocked, 'payment-sandbox').decision, 'SELECTED');
  });

  it('selects authentication and portal modules for a corporate site when a login portal is observed', () => {
    const site = classification({
      primaryType: 'CORPORATE_INFORMATIONAL',
      features: [
        feat('corp', 'corporate_information', 'OBSERVED'),
        feat('login', 'login_form', 'OBSERVED'),
        feat('dash', 'dashboard_account', 'OBSERVED'),
        feat('gate', 'protected_routes', 'OBSERVED'),
      ],
    });
    const withoutCreds = planOf(site, { credentialsPresent: false });
    assert.equal(decision(withoutCreds, 'authentication').decision, 'SELECTED');
    assert.equal(decision(withoutCreds, 'authentication').gate, 'evidence');
    assert.equal(decision(withoutCreds, 'functional-ui').decision, 'SELECTED');
    assert.equal(decision(withoutCreds, 'dashboards').decision, 'NOT_TESTED');
    assert.equal(decision(withoutCreds, 'session-lifecycle').decision, 'REQUIRES_CONFIGURATION');
    assert.match(decision(withoutCreds, 'authentication').reason, /OBSERVED|login/i);
    const withCreds = planOf(site, { credentialsPresent: true });
    assert.equal(decision(withCreds, 'session-lifecycle').decision, 'SELECTED');
    assert.equal(decision(withCreds, 'authentication').decision, 'SELECTED');
    const noPortal = planOf(
      classification({
        primaryType: 'CORPORATE_INFORMATIONAL',
        features: [feat('corp', 'corporate_information', 'OBSERVED'), feat('login', 'login_form', 'NOT_FOUND')],
      })
    );
    assert.equal(decision(noPortal, 'authentication').decision, 'NOT_APPLICABLE');
  });

  it('selects a capability from OBSERVED features even when the primary type does not match', () => {
    const site = classification({
      primaryType: 'CORPORATE_INFORMATIONAL',
      features: [feat('cards', 'product_cards', 'OBSERVED'), feat('cart', 'cart_checkout_indicators', 'NOT_FOUND')],
    });
    const plan = planOf(site);
    assert.equal(decision(plan, 'product-catalog').decision, 'NOT_TESTED');
    assert.equal(decision(plan, 'cart').decision, 'NOT_APPLICABLE');
  });

  it('keeps public-page modules selected when credentials are missing', () => {
    const seed = 'https://saas.test/';
    const site = classifyWebsite(
      artifacts(
        seed,
        [
          page(seed, 'SaaS Marketing', { depth: 0 }),
          page(`${seed}login`, 'Login', { authDiscovery: { ...LOGIN_AUTH, url: `${seed}login` } }),
          page(`${seed}dashboard`, 'Dashboard', { access: 'gated', gatedReason: 'session' }),
          page(`${seed}settings`, 'Account settings', { access: 'gated' }),
        ],
        [el(`${seed}dashboard`, 'ws', { accessibleName: 'Workspace', elementType: 'button' })]
      ),
      { now: NOW }
    );
    assert.equal(site.primaryType, 'SAAS_WEB_APPLICATION');
    const plan = planOf(site, { credentialsPresent: false });
    assert.equal(decision(plan, 'functional-ui').decision, 'SELECTED');
    assert.equal(decision(plan, 'seo').decision, 'SELECTED');
    assert.equal(decision(plan, 'authentication').decision, 'SELECTED');
    assert.equal(decision(plan, 'session-lifecycle').decision, 'REQUIRES_CONFIGURATION');
    assert.notEqual(decision(plan, 'functional-ui').decision, 'BLOCKED');
    assert.match(decision(plan, 'session-lifecycle').reason, /credential|QA_USERNAME|configuration/i);
  });

  it('selects session-lifecycle when a login form is observed and credentials are present', () => {
    const site = classification({
      primaryType: 'SAAS_WEB_APPLICATION',
      features: [feat('login', 'login_form', 'OBSERVED'), feat('dash', 'dashboard_account', 'OBSERVED')],
    });
    const plan = planOf(site, { credentialsPresent: true });
    assert.equal(decision(plan, 'session-lifecycle').decision, 'SELECTED');
    assert.equal(decision(plan, 'authentication').decision, 'SELECTED');
    assert.equal(decision(plan, 'dashboards').decision, 'NOT_TESTED');
  });

  it('plans booking observation and blocks reservation mutations without authorization', () => {
    const seed = 'https://stay.test/';
    const site = classifyWebsite(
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
    assert.equal(site.primaryType, 'BOOKING_RESERVATION');
    const plan = planOf(site, { authorizePayments: false });
    assert.equal(decision(plan, 'availability').decision, 'NOT_TESTED');
    assert.equal(decision(plan, 'date-selection').decision, 'NOT_TESTED');
    assert.equal(decision(plan, 'reservations').decision, 'BLOCKED');
    assert.equal(decision(plan, 'cancellation-workflows').decision, 'BLOCKED');
    assert.match(decision(plan, 'reservations').reason, /forbidden|authorization/i);
  });

  it('plans publishing modules from article evidence', () => {
    const seed = 'https://news.test/';
    const site = classifyWebsite(
      artifacts(seed, [
        page(seed, 'Home', { depth: 0 }),
        page(`${seed}blog`, 'Blog'),
        page(`${seed}blog/launch`, 'Launch notes', { h1s: ['Posted on 9 Oct', 'By author'] }),
      ]),
      { now: NOW }
    );
    assert.equal(site.primaryType, 'BLOG_PUBLISHING');
    const plan = planOf(site);
    assert.equal(decision(plan, 'articles').decision, 'SELECTED');
    assert.equal(decision(plan, 'publishing-metadata').decision, 'SELECTED');
    assert.equal(decision(plan, 'categories').decision, 'NOT_TESTED');
    assert.equal(decision(plan, 'author-information').decision, 'NOT_TESTED');
    assert.equal(decision(plan, 'cart').decision, 'NOT_APPLICABLE');
  });

  it('plans both commerce and publishing rows for a hybrid site', () => {
    const seed = 'https://hybrid.test/';
    const site = classifyWebsite(
      artifacts(
        seed,
        [
          page(seed, 'Home', { depth: 0 }),
          page(`${seed}products`, 'Products', {
            outboundLinks: [{ href: `${seed}products/a`, text: 'Lamp $40.00' }],
          }),
          page(`${seed}products/a`, 'Lamp', { metaDescription: 'Lamp 40.00 USD' }),
          page(`${seed}cart`, 'Cart'),
          page(`${seed}blog`, 'Blog'),
          page(`${seed}blog/launch`, 'Launch notes', { h1s: ['Posted on 9 Oct', 'By author'] }),
        ],
        [
          el(`${seed}products`, 'add', { accessibleName: 'Add to cart', elementType: 'button' }),
          el(`${seed}products`, 'card', { elementType: 'card', accessibleName: 'Lamp $40.00' }),
        ]
      ),
      { now: NOW }
    );
    assert.equal(site.primaryType, 'HYBRID');
    const plan = planOf(site);
    assert.ok(plan.classification.secondaryTypes.includes('ECOMMERCE'));
    assert.ok(plan.classification.secondaryTypes.includes('BLOG_PUBLISHING'));
    assert.equal(decision(plan, 'cart').decision, 'NOT_TESTED');
    assert.equal(decision(plan, 'articles').decision, 'SELECTED');
    assert.equal(decision(plan, 'functional-ui').decision, 'SELECTED');
  });

  it('blocks heavy performance until authorized and selects it when the flag is set', () => {
    const site = classification({
      primaryType: 'CORPORATE_INFORMATIONAL',
      features: [feat('corp', 'corporate_informational', 'OBSERVED')],
    });
    const blocked = planOf(site, { authorizeHeavy: false });
    assert.equal(decision(blocked, 'performance').decision, 'SELECTED');
    assert.equal(decision(blocked, 'performance-heavy').decision, 'BLOCKED');
    const authorized = planOf(site, { authorizeHeavy: true });
    assert.equal(decision(authorized, 'performance-heavy').decision, 'SELECTED');
  });

  it('keeps workflows REQUIRES_CONFIGURATION until documented pairs exist', () => {
    const site = classification({
      primaryType: 'SAAS_WEB_APPLICATION',
      features: [feat('login', 'login_form', 'OBSERVED'), feat('dash', 'dashboard_account', 'OBSERVED')],
    });
    const plan = planOf(site, { documentedWorkflows: false, apiUrlPresent: false });
    assert.equal(decision(plan, 'workflows').decision, 'REQUIRES_CONFIGURATION');
    const ready = planOf(site, { documentedWorkflows: true, apiUrlPresent: true });
    assert.equal(decision(ready, 'workflows').decision, 'SELECTED');
  });

  it('records api as NOT_APPLICABLE when the inventory exists and has no observed calls', () => {
    const site = classification({
      primaryType: 'CORPORATE_INFORMATIONAL',
      features: [feat('api', 'observable_network_api', 'NOT_FOUND')],
    });
    const plan = planOf(site, { apiUrlPresent: true });
    assert.equal(decision(plan, 'api').decision, 'NOT_APPLICABLE');
  });

  it('orders selected modules by declared dependencies', () => {
    const site = classification({ primaryType: 'CORPORATE_INFORMATIONAL' });
    const plan = planOf(site);
    const order = plan.executionOrder;
    assert.ok(order.indexOf('preflight') < order.indexOf('discovery'));
    assert.ok(order.indexOf('discovery') < order.indexOf('inventory'));
    assert.ok(order.indexOf('inventory') < order.indexOf('functional-ui'));
    assert.ok(order.indexOf('failure-analysis') < order.indexOf('retest'));
    assert.ok(order.indexOf('coverage') < order.indexOf('reporting-final'));
    assert.ok(!order.includes('cart'));
    assert.ok(!order.includes('payment-sandbox'));
  });
});
