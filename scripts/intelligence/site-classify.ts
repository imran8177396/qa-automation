import type { IntelligenceArtifacts } from './load-artifacts';
import {
  SITE_CLASSIFICATION_LIMITATIONS,
  SITE_CLASSIFICATION_SCHEMA,
  SITE_CLASSIFICATION_VERSION,
  type ClassificationEvidence,
  type ConfidenceBand,
  type SiteClassification,
  type SiteType,
  type TypeScore,
} from './site-classification-types';
import { collectSiteSignals, pathMatches, pathOf, textsOnNonHome, type SiteSignalBag, type TextHit } from './site-signals';

const PRICE =
  /(?:[$€£¥]|USD|EUR|GBP)\s?\d[\d,]*(?:\.\d{2})?|\b\d[\d,]*(?:\.\d{2})?\s?(?:USD|EUR|GBP)\b/;
const CART_CONTROL = /\b(add to cart|add to bag|add to basket|view cart|shopping cart|checkout)\b/i;
const MARKETPLACE = /\b(sold by|from \d+ sellers?|multiple sellers?|vendor store|marketplace)\b/i;
const BOOKING_CONTROL = /\b(check-?in|check-?out|guests?|availability|reserve|book now|reservation)\b/i;
const ARTICLE = /\b(posted on|published|by author|min read|comments?)\b/i;
const COURSE = /\b(enroll|curriculum|lesson|module|course catalog|syllabus)\b/i;
const FORUM = /\b(reply|thread|posted by|replies|forum topic)\b/i;
const DASHBOARD = /\b(dashboard|workspace|billing|account settings|console)\b/i;
const PORTFOLIO = /\b(case study|selected work|my work|projects? gallery)\b/i;
const HEALTH = /\b(patient portal|medical record|telehealth|clinic appointment)\b/i;
const FINANCE_TX = /\b(wire transfer|account balance|routing number|trade order)\b/i;
const GOV_SERVICE = /\b(apply for a permit|citizen service|government service|official form)\b/i;
const DIRECTORY = /\b(find a|browse listings|search directory)\b/i;

const ROUTE = {
  cart: /^(cart|basket|bag|checkout)$/i,
  shop: /^(product|products|shop|store|catalog|sku)$/i,
  blog: /^(blog|article|articles|posts|news|journal)$/i,
  book: /^(book|booking|reservation|reservations|availability)$/i,
  course: /^(course|courses|lesson|lessons|learn|lms|classroom)$/i,
  forum: /^(forum|forums|thread|topic|topics|community)$/i,
  directory: /^(directory|listings|listing)$/i,
  app: /^(dashboard|app|account|settings|billing|workspace|console)$/i,
  corp: /^(about|contact|services|careers|team|company)$/i,
  portfolio: /^(work|works|portfolio|projects|gallery|case-studies|case-study)$/i,
  health: /^(patient|patients|clinic|appointment|appointments|records)$/i,
  finance: /^(transfer|transfers|balance|portfolio|trading|accounts)$/i,
  gov: /^(permits?|citizens?|agenc(y|ies)|services)$/i,
};

const CANDIDATE_FLOOR = 0.4;

function hits(list: TextHit[], pattern: RegExp): TextHit[] {
  return list.filter((row) => pattern.test(row.text));
}

function routesMatching(routes: string[], pattern: RegExp): string[] {
  return routes.filter((route) => pathMatches(pathOf(route), pattern));
}

function uniqueUrls(rows: Array<{ url: string }>): string[] {
  return [...new Set(rows.map((row) => row.url))];
}

function feature(
  id: string,
  featureName: string,
  status: ClassificationEvidence['status'],
  detail: string,
  sources: string[]
): ClassificationEvidence {
  return { id, feature: featureName, status, detail, sources: sources.slice(0, 8) };
}

function band(score: number): ConfidenceBand {
  if (score >= 0.75) return 'high';
  if (score >= 0.55) return 'medium';
  if (score >= CANDIDATE_FLOOR) return 'low';
  return 'none';
}

function scoreType(
  type: TypeScore['type'],
  observed: ClassificationEvidence[],
  inferred: ClassificationEvidence[],
  reason: string,
  extraObservedGroups = 0
): TypeScore {
  const observedGroups = observed.length + extraObservedGroups;
  const inferredGroups = inferred.length;
  const score = Math.min(1, observedGroups * 0.28 + inferredGroups * 0.08);
  return {
    type,
    score: Number(score.toFixed(2)),
    observedGroups,
    inferredGroups,
    evidenceIds: [...observed, ...inferred].map((row) => row.id),
    reason,
  };
}

/** Combined OBSERVED features already required two independent signals. */
function comboBoost(rows: ClassificationEvidence[]): number {
  return rows.some((row) => row.status === 'OBSERVED') ? 1 : 0;
}

function qualifies(row: TypeScore): boolean {
  return row.observedGroups >= 2 || (row.observedGroups >= 1 && row.inferredGroups >= 2 && row.score >= CANDIDATE_FLOOR);
}

/**
 * Optional AI hook. The default implementation never calls a network API.
 * A test or future provider may annotate uncertainty only — it cannot replace
 * deterministic primary types that already have OBSERVED evidence.
 */
export interface SiteClassificationAiProvider {
  annotate?(input: { classification: SiteClassification; signals: SiteSignalBag }): string[] | null;
}

export function classifyWebsite(
  artifacts: IntelligenceArtifacts,
  options?: { now?: string; ai?: SiteClassificationAiProvider | null }
): SiteClassification {
  const generatedAt = options?.now ?? new Date().toISOString();
  const signals = collectSiteSignals(artifacts);
  const features: ClassificationEvidence[] = [];
  const uncertainty: string[] = [];

  if (signals.pageCount === 0) {
    return {
      schema: SITE_CLASSIFICATION_SCHEMA,
      version: SITE_CLASSIFICATION_VERSION,
      generatedAt,
      seedUrl: signals.seedUrl,
      method: 'deterministic-rules',
      aiUsed: false,
      aiStatus: 'NOT_TESTED',
      primaryType: 'UNKNOWN',
      secondaryTypes: [],
      confidence: 0,
      confidenceBand: 'none',
      alternatives: [],
      features: [
        feature(
          'artifacts-missing',
          'discovery_artifacts',
          'NOT_FOUND',
          'No pages were available. Classification cannot invent a website type.',
          []
        ),
      ],
      uncertainty: ['Discovery artifacts are missing or empty.'],
      limitations: [...SITE_CLASSIFICATION_LIMITATIONS],
      completeness: 'MISSING',
    };
  }

  features.push(
    feature(
      'domain-ignored',
      'domain_name',
      'NOT_TESTED',
      `Host ${signals.host ?? '(unknown)'} is recorded but not used as a classification signal.`,
      signals.seedUrl ? [signals.seedUrl] : []
    )
  );

  const homeTitle = signals.titles.filter((row) => pathOf(row.url) === '/' || row.url === signals.seedUrl);
  if (homeTitle.length > 0) {
    features.push(
      feature(
        'homepage-title-only',
        'homepage_title',
        'INFERRED',
        `Homepage title recorded (${homeTitle.map((row) => row.text).join('; ')}). Title alone cannot set the primary type.`,
        uniqueUrls(homeTitle)
      )
    );
  }

  const nonHomeText = [
    ...textsOnNonHome(signals.titles, signals.seedUrl),
    ...textsOnNonHome(signals.headings, signals.seedUrl),
    ...signals.links,
    ...signals.names,
    ...signals.meta,
  ];

  const cartRoutes = routesMatching(signals.routes, ROUTE.cart);
  const shopRoutes = routesMatching(signals.routes, ROUTE.shop);
  const cartControls = hits(signals.names, CART_CONTROL);
  if (cartRoutes.length > 0 && cartControls.length > 0) {
    features.push(
      feature(
        'cart-checkout-observed',
        'cart_checkout_indicators',
        'OBSERVED',
        `Cart/checkout route(s) and control name(s) observed: ${cartRoutes.slice(0, 3).join(', ')}.`,
        [...cartRoutes, ...uniqueUrls(cartControls)]
      )
    );
  } else if (cartRoutes.length > 0 || cartControls.length > 0) {
    features.push(
      feature(
        'cart-checkout-inferred',
        'cart_checkout_indicators',
        'INFERRED',
        cartRoutes.length > 0
          ? `Cart/checkout-like route observed without a matching control name: ${cartRoutes[0]}.`
          : `Cart/checkout-like control name observed without a cart route.`,
        cartRoutes.length > 0 ? cartRoutes : uniqueUrls(cartControls)
      )
    );
  } else {
    features.push(
      feature('cart-checkout-absent', 'cart_checkout_indicators', 'NOT_FOUND', 'No cart or checkout route or control was observed.', [])
    );
  }

  features.push(
    feature(
      'payment-processing',
      'payment_processing_active',
      'NOT_TESTED',
      'Payment processing is not verified. A checkout page, price, or ecommerce type is not evidence that payments are active.',
      cartRoutes
    )
  );

  const priceHits = nonHomeText.filter((row) => PRICE.test(row.text));
  const pricePages = uniqueUrls(priceHits);
  if (pricePages.length >= 2 || priceHits.length >= 3) {
    features.push(
      feature(
        'price-observed',
        'price_patterns',
        'OBSERVED',
        `Price-like text observed on ${pricePages.length} page(s) / ${priceHits.length} string(s).`,
        pricePages
      )
    );
  } else if (priceHits.length > 0) {
    features.push(
      feature('price-inferred', 'price_patterns', 'INFERRED', 'A single price-like string is not enough to claim commerce.', pricePages)
    );
  } else {
    features.push(feature('price-absent', 'price_patterns', 'NOT_FOUND', 'No price-like text was observed outside a lone homepage title.', []));
  }

  if (signals.cardOrList > 0 && shopRoutes.length > 0) {
    features.push(
      feature(
        'product-cards-observed',
        'product_cards',
        'OBSERVED',
        `${signals.cardOrList} card/list control(s) observed together with shop/product route(s).`,
        shopRoutes
      )
    );
  } else if (signals.cardOrList > 0) {
    features.push(
      feature(
        'product-cards-inferred',
        'product_cards',
        'INFERRED',
        'Card/list controls exist but no shop/product route was observed — not treated as product cards.',
        []
      )
    );
  } else {
    features.push(feature('product-cards-absent', 'product_cards', 'NOT_FOUND', 'No card/list + shop-route pair was observed.', []));
  }

  const sellerHits = hits(nonHomeText, MARKETPLACE);
  if (sellerHits.length > 0 && (pricePages.length >= 2 || shopRoutes.length > 0)) {
    features.push(
      feature(
        'marketplace-observed',
        'multi_seller_indicators',
        'OBSERVED',
        'Multi-seller wording observed together with listing/price evidence.',
        uniqueUrls(sellerHits)
      )
    );
  } else if (sellerHits.length > 0) {
    features.push(
      feature(
        'marketplace-inferred',
        'multi_seller_indicators',
        'INFERRED',
        'Seller wording without listing/price corroboration is not a marketplace.',
        uniqueUrls(sellerHits)
      )
    );
  } else {
    features.push(feature('marketplace-absent', 'multi_seller_indicators', 'NOT_FOUND', 'No multi-seller evidence was observed.', []));
  }

  if (signals.loginPages > 0 || signals.passwordControls > 0) {
    features.push(
      feature(
        'login-observed',
        'login_form',
        'OBSERVED',
        `Login evidence: ${signals.loginPages} login page(s), ${signals.passwordControls} password control(s).`,
        []
      )
    );
  } else {
    features.push(feature('login-absent', 'login_form', 'NOT_FOUND', 'No login form or password control was observed.', []));
  }

  if (signals.gatedPages > 0) {
    features.push(
      feature(
        'protected-routes-observed',
        'protected_routes',
        'OBSERVED',
        `${signals.gatedPages} gated page(s) recorded by discovery.`,
        []
      )
    );
  } else {
    features.push(feature('protected-routes-absent', 'protected_routes', 'NOT_FOUND', 'No gated pages were recorded.', []));
  }

  if (signals.loginPages > 0 && signals.publicOkPages > 0) {
    features.push(
      feature(
        'sitewide-auth',
        'site_wide_authentication',
        'NOT_FOUND',
        'A login page exists alongside public pages. The whole site is not classified as authentication-required.',
        []
      )
    );
    uncertainty.push('Login is present; public pages were also observed, so site-wide auth is not claimed.');
  } else if (signals.loginPages > 0 && signals.publicOkPages === 0 && signals.gatedPages > 0) {
    features.push(
      feature(
        'sitewide-auth-unknown',
        'site_wide_authentication',
        'UNKNOWN',
        'Login and gated pages were seen, but discovery did not prove every route is protected.',
        []
      )
    );
  } else {
    features.push(
      feature(
        'sitewide-auth-untested',
        'site_wide_authentication',
        'NOT_TESTED',
        'Site-wide authentication was not established from the crawl.',
        []
      )
    );
  }

  const appRoutes = routesMatching(signals.routes, ROUTE.app);
  const dashboardNames = hits(signals.names, DASHBOARD);
  if (appRoutes.length > 0 && (signals.loginPages > 0 || signals.gatedPages > 0 || dashboardNames.length > 0)) {
    features.push(
      feature(
        'saas-surface-observed',
        'dashboard_account',
        'OBSERVED',
        `Account/dashboard route(s) with login or gated evidence: ${appRoutes.slice(0, 4).join(', ')}.`,
        appRoutes
      )
    );
  } else if (appRoutes.length > 0 || dashboardNames.length > 0) {
    features.push(
      feature(
        'saas-surface-inferred',
        'dashboard_account',
        'INFERRED',
        'Dashboard/account wording or route without login/gated corroboration.',
        appRoutes
      )
    );
  } else {
    features.push(feature('saas-surface-absent', 'dashboard_account', 'NOT_FOUND', 'No dashboard/account application surface was observed.', []));
  }

  const bookRoutes = routesMatching(signals.routes, ROUTE.book);
  const bookingNames = hits(signals.names, BOOKING_CONTROL);
  if (signals.dateControls > 0 && (bookRoutes.length > 0 || bookingNames.length > 0)) {
    features.push(
      feature(
        'booking-observed',
        'booking_date_selection',
        'OBSERVED',
        `Date control(s) (${signals.dateControls}) with booking route or booking control name.`,
        bookRoutes
      )
    );
  } else if (signals.dateControls > 0 || bookRoutes.length > 0 || bookingNames.length > 0) {
    features.push(
      feature(
        'booking-inferred',
        'booking_date_selection',
        'INFERRED',
        'Date or booking signal seen in isolation — not enough for a reservation product.',
        bookRoutes
      )
    );
  } else {
    features.push(feature('booking-absent', 'booking_date_selection', 'NOT_FOUND', 'No booking route plus date-selection pair was observed.', []));
  }

  const blogRoutes = routesMatching(signals.routes, ROUTE.blog);
  const articleHits = hits(nonHomeText, ARTICLE);
  if (blogRoutes.length >= 2 || (blogRoutes.length >= 1 && articleHits.length > 0)) {
    features.push(
      feature(
        'blog-observed',
        'article_publishing',
        'OBSERVED',
        `Publishing routes (${blogRoutes.length}) and/or article metadata strings (${articleHits.length}).`,
        blogRoutes
      )
    );
  } else if (blogRoutes.length > 0 || articleHits.length > 0) {
    features.push(
      feature('blog-inferred', 'article_publishing', 'INFERRED', 'A single blog-like route or phrase is not a publishing site.', blogRoutes)
    );
  } else {
    features.push(feature('blog-absent', 'article_publishing', 'NOT_FOUND', 'No article/publishing structure was observed.', []));
  }

  const courseRoutes = routesMatching(signals.routes, ROUTE.course);
  const courseHits = hits(nonHomeText, COURSE);
  if (courseRoutes.length > 0 && courseHits.length > 0) {
    features.push(
      feature('lms-observed', 'education_lms', 'OBSERVED', 'Course/lesson route(s) plus enroll/curriculum-like wording.', courseRoutes)
    );
  } else if (courseRoutes.length > 0 || courseHits.length > 0) {
    features.push(feature('lms-inferred', 'education_lms', 'INFERRED', 'Education wording or route without the other signal.', courseRoutes));
  } else {
    features.push(feature('lms-absent', 'education_lms', 'NOT_FOUND', 'No course/lesson cluster was observed.', []));
  }

  const forumRoutes = routesMatching(signals.routes, ROUTE.forum);
  const forumHits = hits(nonHomeText, FORUM);
  if (forumRoutes.length > 0 && forumHits.length > 0) {
    features.push(feature('forum-observed', 'community_forum', 'OBSERVED', 'Forum route(s) plus thread/reply wording.', forumRoutes));
  } else if (forumRoutes.length > 0 || forumHits.length > 0) {
    features.push(feature('forum-inferred', 'community_forum', 'INFERRED', 'Forum wording or route without the other signal.', forumRoutes));
  } else {
    features.push(feature('forum-absent', 'community_forum', 'NOT_FOUND', 'No forum/thread cluster was observed.', []));
  }

  const directoryRoutes = routesMatching(signals.routes, ROUTE.directory);
  const directoryHits = hits(nonHomeText, DIRECTORY);
  if ((directoryRoutes.length > 0 || signals.searchControls > 0) && (signals.cardOrList > 0 || directoryHits.length > 0)) {
    features.push(
      feature(
        'directory-observed',
        'directory_listing',
        'OBSERVED',
        'Directory/listing route or search together with listing controls or directory wording.',
        directoryRoutes
      )
    );
  } else if (directoryRoutes.length > 0 || directoryHits.length > 0) {
    features.push(feature('directory-inferred', 'directory_listing', 'INFERRED', 'Directory wording/route without listing corroboration.', directoryRoutes));
  } else {
    features.push(feature('directory-absent', 'directory_listing', 'NOT_FOUND', 'No directory/listing cluster was observed.', []));
  }

  const corpRoutes = routesMatching(signals.routes, ROUTE.corp);
  if (corpRoutes.length >= 2) {
    features.push(
      feature(
        'corporate-nav-observed',
        'corporate_information',
        'OBSERVED',
        `Multiple informational routes: ${corpRoutes.slice(0, 5).join(', ')}.`,
        corpRoutes
      )
    );
  } else if (corpRoutes.length === 1) {
    features.push(feature('corporate-nav-inferred', 'corporate_information', 'INFERRED', `One informational route: ${corpRoutes[0]}.`, corpRoutes));
  } else {
    features.push(feature('corporate-nav-absent', 'corporate_information', 'NOT_FOUND', 'No about/contact/services cluster was observed.', []));
  }

  const portfolioRoutes = routesMatching(signals.routes, ROUTE.portfolio);
  const portfolioHits = hits(nonHomeText, PORTFOLIO);
  if (portfolioRoutes.length > 0 && (portfolioHits.length > 0 || corpRoutes.length > 0)) {
    features.push(
      feature('portfolio-observed', 'portfolio', 'OBSERVED', 'Work/portfolio route(s) with portfolio wording or a contact/about page.', portfolioRoutes)
    );
  } else if (portfolioRoutes.length > 0 || portfolioHits.length > 0) {
    features.push(feature('portfolio-inferred', 'portfolio', 'INFERRED', 'Portfolio wording or route without corroboration.', portfolioRoutes));
  } else {
    features.push(feature('portfolio-absent', 'portfolio', 'NOT_FOUND', 'No portfolio/work cluster was observed.', []));
  }

  const healthRoutes = routesMatching(signals.routes, ROUTE.health);
  const healthHits = hits(nonHomeText, HEALTH);
  if (healthRoutes.length > 0 && (healthHits.length > 0 || (signals.dateControls > 0 && signals.loginPages > 0))) {
    features.push(
      feature('health-observed', 'healthcare_portal', 'OBSERVED', 'Patient/clinic route(s) plus portal/appointment corroboration.', healthRoutes)
    );
  } else if (healthRoutes.length > 0 || healthHits.length > 0) {
    features.push(feature('health-inferred', 'healthcare_portal', 'INFERRED', 'Healthcare wording or route without portal corroboration.', healthRoutes));
  } else {
    features.push(feature('health-absent', 'healthcare_portal', 'NOT_FOUND', 'No healthcare portal cluster was observed.', []));
  }

  const financeRoutes = routesMatching(signals.routes, ROUTE.finance);
  const financeHits = hits(nonHomeText, FINANCE_TX);
  if (financeRoutes.length > 0 && financeHits.length > 0 && (signals.loginPages > 0 || signals.gatedPages > 0)) {
    features.push(
      feature(
        'finance-observed',
        'financial_transactional',
        'OBSERVED',
        'Financial route(s) plus transactional wording and login/gated evidence. Checkout is not used as proof.',
        financeRoutes
      )
    );
  } else if (financeRoutes.length > 0 || financeHits.length > 0) {
    features.push(
      feature(
        'finance-inferred',
        'financial_transactional',
        'INFERRED',
        'Financial wording or route without transactional + auth corroboration. Checkout is ignored here.',
        financeRoutes
      )
    );
  } else {
    features.push(
      feature('finance-absent', 'financial_transactional', 'NOT_FOUND', 'No financial-transaction cluster was observed (checkout is not counted).', [])
    );
  }

  const govRoutes = routesMatching(signals.routes, ROUTE.gov);
  const govHits = hits(nonHomeText, GOV_SERVICE);
  if (govHits.length > 0 && corpRoutes.length > 0) {
    features.push(
      feature(
        'gov-observed',
        'government_public_service',
        'OBSERVED',
        'Official-service wording plus informational service pages. Domain TLD is not used.',
        uniqueUrls(govHits)
      )
    );
  } else if (govRoutes.length > 0 || govHits.length > 0) {
    features.push(
      feature(
        'gov-inferred',
        'government_public_service',
        'INFERRED',
        'Government-like wording or /services route without official-service corroboration. Domain TLD is ignored.',
        govRoutes
      )
    );
  } else {
    features.push(
      feature('gov-absent', 'government_public_service', 'NOT_FOUND', 'No government public-service cluster was observed. Domain TLD is ignored.', [])
    );
  }

  if (signals.formCount >= 2 && signals.loginPages > 0 && appRoutes.length === 0 && cartRoutes.length === 0) {
    features.push(
      feature(
        'generic-app-observed',
        'generic_web_application',
        'OBSERVED',
        'Multiple forms and login without a more specific application cluster.',
        []
      )
    );
  } else if (signals.formCount >= 2) {
    features.push(
      feature('generic-app-inferred', 'generic_web_application', 'INFERRED', 'Multiple forms without a login + app-route pair.', [])
    );
  } else {
    features.push(feature('generic-app-absent', 'generic_web_application', 'NOT_FOUND', 'No generic application cluster was observed.', []));
  }

  if (signals.sitemapObserved) {
    features.push(feature('sitemap-observed', 'sitemap', 'OBSERVED', 'A sitemap.xml or robots.txt URL was present in the crawl.', []));
  } else {
    features.push(
      feature(
        'sitemap-untested',
        'sitemap',
        signals.hasDiscovery ? 'NOT_FOUND' : 'NOT_TESTED',
        signals.hasDiscovery
          ? 'No sitemap.xml / robots.txt URL appeared in the crawled set.'
          : 'Sitemap/robots were not inspected because discovery.json is missing.',
        []
      )
    );
  }

  if (signals.robotsMeta.length > 0) {
    features.push(
      feature('robots-meta-observed', 'robots_metadata', 'OBSERVED', `${signals.robotsMeta.length} page(s) exposed a robots meta value.`, [])
    );
  } else {
    features.push(
      feature(
        'robots-meta-untested',
        'robots_metadata',
        signals.hasDiscovery ? 'NOT_FOUND' : 'NOT_TESTED',
        'No robots meta was present on discovered pages (or discovery.json is missing).',
        []
      )
    );
  }

  if (signals.apiPaths.length > 0) {
    features.push(
      feature(
        'api-observed',
        'observable_network_api',
        'OBSERVED',
        `${signals.apiPaths.length} observed xhr/fetch path(s). Paths are not invented.`,
        signals.apiPaths.slice(0, 6)
      )
    );
  } else {
    features.push(
      feature(
        'api-untested',
        'observable_network_api',
        signals.hasApiInventory ? 'NOT_FOUND' : 'NOT_TESTED',
        'No xhr/fetch calls were in the API inventory (or that inventory was not loaded).',
        []
      )
    );
  }

  const byId = new Map(features.map((row) => [row.id, row]));
  const pick = (...ids: string[]): ClassificationEvidence[] =>
    ids.map((id) => byId.get(id)).filter((row): row is ClassificationEvidence => Boolean(row));

  const observedOf = (rows: ClassificationEvidence[]) => rows.filter((row) => row.status === 'OBSERVED');
  const inferredOf = (rows: ClassificationEvidence[]) => rows.filter((row) => row.status === 'INFERRED');

  const alternatives: TypeScore[] = [
    scoreType(
      'ECOMMERCE',
      observedOf(pick('cart-checkout-observed', 'price-observed', 'product-cards-observed')),
      inferredOf(pick('cart-checkout-inferred', 'price-inferred', 'product-cards-inferred')),
      'Needs price evidence plus cart/checkout or product-card corroboration. Checkout ≠ payments.'
    ),
    scoreType(
      'MARKETPLACE',
      observedOf(pick('marketplace-observed')),
      inferredOf(pick('marketplace-inferred')),
      'Needs multi-seller evidence plus listing/price — not a single-brand shop.',
      comboBoost(pick('marketplace-observed'))
    ),
    scoreType(
      'SAAS_WEB_APPLICATION',
      observedOf(pick('saas-surface-observed', 'login-observed', 'protected-routes-observed')),
      inferredOf(pick('saas-surface-inferred')),
      'Needs an account/dashboard surface plus login or gated pages. A marketing login is not enough.'
    ),
    scoreType(
      'BOOKING_RESERVATION',
      observedOf(pick('booking-observed')),
      inferredOf(pick('booking-inferred')),
      'Needs a date control together with a booking route or booking control name.',
      comboBoost(pick('booking-observed'))
    ),
    scoreType(
      'BLOG_PUBLISHING',
      observedOf(pick('blog-observed')),
      inferredOf(pick('blog-inferred')),
      'Needs more than one publishing route or a route plus article metadata.',
      comboBoost(pick('blog-observed'))
    ),
    scoreType(
      'EDUCATION_LMS',
      observedOf(pick('lms-observed')),
      inferredOf(pick('lms-inferred')),
      'Needs course/lesson routes plus enroll/curriculum wording.',
      comboBoost(pick('lms-observed'))
    ),
    scoreType(
      'COMMUNITY_FORUM',
      observedOf(pick('forum-observed')),
      inferredOf(pick('forum-inferred')),
      'Needs forum routes plus thread/reply wording.',
      comboBoost(pick('forum-observed'))
    ),
    scoreType(
      'DIRECTORY_LISTING',
      observedOf(pick('directory-observed')),
      inferredOf(pick('directory-inferred')),
      'Needs listing/search plus directory wording or listing controls. Autoindex is not this type.',
      comboBoost(pick('directory-observed'))
    ),
    scoreType(
      'CORPORATE_INFORMATIONAL',
      observedOf(pick('corporate-nav-observed')),
      inferredOf(pick('corporate-nav-inferred')),
      'Informational about/contact/services cluster without a stronger transactional type.',
      comboBoost(pick('corporate-nav-observed'))
    ),
    scoreType(
      'PORTFOLIO',
      observedOf(pick('portfolio-observed')),
      inferredOf(pick('portfolio-inferred')),
      'Work/portfolio routes plus contact/about or portfolio wording.',
      comboBoost(pick('portfolio-observed'))
    ),
    scoreType(
      'HEALTHCARE_PORTAL',
      observedOf(pick('health-observed')),
      inferredOf(pick('health-inferred')),
      'Patient/clinic routes plus portal/appointment corroboration. The word health is not enough.',
      comboBoost(pick('health-observed'))
    ),
    scoreType(
      'FINANCIAL_TRANSACTIONAL',
      observedOf(pick('finance-observed')),
      inferredOf(pick('finance-inferred')),
      'Transactional finance wording + route + auth. Checkout is excluded.',
      comboBoost(pick('finance-observed'))
    ),
    scoreType(
      'GOVERNMENT_PUBLIC_SERVICE',
      observedOf(pick('gov-observed')),
      inferredOf(pick('gov-inferred')),
      'Official-service wording plus informational pages. Domain TLD is ignored.',
      comboBoost(pick('gov-observed'))
    ),
    scoreType(
      'GENERIC_WEB_APPLICATION',
      observedOf(pick('generic-app-observed')),
      inferredOf(pick('generic-app-inferred')),
      'Forms + login without a more specific product type.',
      comboBoost(pick('generic-app-observed'))
    ),
  ].sort((a, b) => b.score - a.score || b.observedGroups - a.observedGroups);

  const candidates = alternatives.filter(qualifies);
  const transactional = new Set<SiteType>([
    'ECOMMERCE',
    'MARKETPLACE',
    'SAAS_WEB_APPLICATION',
    'BOOKING_RESERVATION',
    'EDUCATION_LMS',
    'COMMUNITY_FORUM',
    'DIRECTORY_LISTING',
    'FINANCIAL_TRANSACTIONAL',
    'HEALTHCARE_PORTAL',
    'GENERIC_WEB_APPLICATION',
  ]);

  let ranked = candidates;
  if (candidates.some((row) => transactional.has(row.type))) {
    ranked = candidates.filter((row) => row.type !== 'CORPORATE_INFORMATIONAL' || row.score > (candidates[0]?.score ?? 0));
    if (ranked.length === 0) ranked = candidates;
  }

  let primaryType: SiteType = 'UNKNOWN';
  let secondaryTypes: SiteType[] = [];
  let confidence = 0;

  if (ranked.length === 0) {
    primaryType = 'UNKNOWN';
    uncertainty.push('No type reached two independent OBSERVED groups (or one OBSERVED plus two INFERRED).');
  } else if (ranked.length >= 2 && ranked[1].score >= CANDIDATE_FLOOR) {
    primaryType = 'HYBRID';
    secondaryTypes = ranked.filter((row) => row.score >= CANDIDATE_FLOOR).slice(0, 4).map((row) => row.type);
    confidence = Number(((ranked[0].score + ranked[1].score) / 2).toFixed(2));
    uncertainty.push(
      `Multiple types independently qualify. Strongest: ${ranked[0].type} (${ranked[0].score}); next: ${ranked[1].type} (${ranked[1].score}).`
    );
  } else {
    primaryType = ranked[0].type;
    secondaryTypes = ranked.slice(1, 3).map((row) => row.type);
    confidence = ranked[0].score;
  }

  if (signals.truncated) {
    uncertainty.push('The crawl was truncated. Classification covers crawled pages only.');
  }
  if (!signals.hasUiInventory) {
    uncertainty.push('UI inventory is missing. Control-name and input-type features are limited.');
  }
  if (!signals.hasDiscovery) {
    uncertainty.push('discovery.json is missing. Meta, robots, and form counts are limited to the page map.');
  }

  let aiUsed = false;
  let aiStatus: SiteClassification['aiStatus'] = 'NOT_TESTED';
  const draft: SiteClassification = {
    schema: SITE_CLASSIFICATION_SCHEMA,
    version: SITE_CLASSIFICATION_VERSION,
    generatedAt,
    seedUrl: signals.seedUrl,
    method: 'deterministic-rules',
    aiUsed,
    aiStatus,
    primaryType,
    secondaryTypes,
    confidence,
    confidenceBand: band(confidence),
    alternatives,
    features,
    uncertainty,
    limitations: [...SITE_CLASSIFICATION_LIMITATIONS],
    completeness: signals.truncated || !signals.hasUiInventory || !signals.hasDiscovery ? 'PARTIAL' : 'COMPLETE',
  };

  if (options?.ai?.annotate) {
    const notes = options.ai.annotate({ classification: draft, signals });
    aiUsed = true;
    aiStatus = 'INFERRED';
    if (notes?.length) draft.uncertainty.push(...notes.map((note) => `AI annotation (non-authoritative): ${note}`));
    draft.aiUsed = aiUsed;
    draft.aiStatus = aiStatus;
  }

  return draft;
}

