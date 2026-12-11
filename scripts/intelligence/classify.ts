import type { DiscoveredPage } from '../discovery/types';
import type { PageMapEntry } from '../discovery/page-map';
import type { UiElementRecord } from '../discovery/ui-scan';
import type { IntelligenceArtifacts } from './load-artifacts';
import type {
  ClassifiedElement,
  ClassifiedPage,
  IntelligenceClassification,
  KindCounts,
  PageKind,
} from './types';
import { PAGE_KINDS } from './types';

const FORM_CATEGORIES = new Set([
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

const LISTING_CATEGORIES = new Set(['list', 'table', 'card', 'pagination']);

function emptyKindCounts(): KindCounts {
  return PAGE_KINDS.reduce((acc, kind) => {
    acc[kind] = 0;
    return acc;
  }, {} as KindCounts);
}

function discoveryPageFor(url: string, artifacts: IntelligenceArtifacts): DiscoveredPage | undefined {
  return artifacts.discovery?.pages.find((page) => page.url === url || page.finalUrl === url);
}

function elementsOn(url: string, artifacts: IntelligenceArtifacts): UiElementRecord[] {
  return artifacts.uiInventory?.elements.filter((el) => el.page === url) ?? [];
}

function sameUrl(left: string, right: string | null | undefined): boolean {
  if (!right) return false;
  try {
    return new URL(left).href === new URL(right).href;
  } catch {
    return left === right;
  }
}

function isFormElement(el: UiElementRecord): boolean {
  return FORM_CATEGORIES.has(el.elementType) || el.inputType === 'password' || el.inputType === 'email';
}

/**
 * Evidence-only page kind. First matching rule wins. Route text alone never
 * classifies a login page (auth discovery documents that as a weak signal).
 */
export function classifyPageKind(
  page:
    | PageMapEntry
    | Pick<
        PageMapEntry,
        'url' | 'route' | 'title' | 'status' | 'ok' | 'access' | 'error' | 'gatedReason' | 'isAutoindex' | 'authDiscovery' | 'h1s'
      >,
  options: {
    seedUrl: string | null;
    elements: UiElementRecord[];
    discoveryPage?: DiscoveredPage;
  }
): { kind: PageKind; evidence: string[] } {
  const evidence: string[] = [];
  const auth = page.authDiscovery ?? options.discoveryPage?.authDiscovery;

  if (page.isAutoindex || options.discoveryPage?.isAutoindex) {
    return { kind: 'autoindex', evidence: ['isAutoindex is true on the discovered page'] };
  }

  const status = page.status ?? options.discoveryPage?.status ?? null;
  if (page.access === 'error' || page.error || options.discoveryPage?.error || (status !== null && status >= 400)) {
    if (page.error) evidence.push(`page.error: ${page.error}`);
    if (options.discoveryPage?.error) evidence.push(`discovery.error: ${options.discoveryPage.error}`);
    if (page.access === 'error') evidence.push('access is error');
    if (status !== null && status >= 400) evidence.push(`HTTP status ${status}`);
    return { kind: 'error', evidence };
  }

  if (page.access === 'gated' || options.discoveryPage?.access === 'gated') {
    const reason = page.gatedReason ?? options.discoveryPage?.gatedReason;
    evidence.push(reason ? `access is gated (${reason})` : 'access is gated');
    return { kind: 'gated', evidence };
  }

  if (auth?.pageType === 'LOGIN_PAGE') {
    evidence.push('authDiscovery.pageType is LOGIN_PAGE');
    return { kind: 'login', evidence };
  }
  if (auth?.evidence.loginFormObserved) {
    evidence.push('authDiscovery.evidence.loginFormObserved');
    return { kind: 'login', evidence };
  }
  if (auth?.evidence.passwordInput) {
    evidence.push('authDiscovery.evidence.passwordInput');
    return { kind: 'login', evidence };
  }
  const passwordField = options.elements.find(
    (el) => el.inputType === 'password' || el.elementKind === 'password-input'
  );
  if (passwordField) {
    evidence.push(`password field observed (${passwordField.elementId})`);
    return { kind: 'login', evidence };
  }

  const formCount = options.discoveryPage?.formCount ?? 0;
  const formFields = options.elements.filter(isFormElement);
  if (formCount > 0 || formFields.length > 0) {
    if (formCount > 0) evidence.push(`discovery formCount=${formCount}`);
    if (formFields.length > 0) evidence.push(`${formFields.length} form-like UI element(s)`);
    return { kind: 'form', evidence };
  }

  const route = page.route || '/';
  if (route === '/' || sameUrl(page.url, options.seedUrl ?? undefined)) {
    evidence.push(route === '/' ? 'route is /' : 'url matches discovery seed');
    return { kind: 'home', evidence };
  }

  const listingSignals = options.elements.filter((el) => LISTING_CATEGORIES.has(el.elementType));
  if (listingSignals.length > 0) {
    evidence.push(
      `observed listing categories: ${[...new Set(listingSignals.map((el) => el.elementType))].join(', ')}`
    );
    return { kind: 'listing', evidence };
  }

  const headings = page.h1s?.filter(Boolean).length ?? options.discoveryPage?.h1s.filter(Boolean).length ?? 0;
  if (page.title?.trim() || headings > 0) {
    if (page.title?.trim()) evidence.push(`title is present (${page.title})`);
    if (headings > 0) evidence.push(`${headings} heading(s)`);
    return { kind: 'content', evidence };
  }

  evidence.push('no stronger observed signal');
  return { kind: 'unknown', evidence };
}

export function classifyElement(el: UiElementRecord, risk: string | null): ClassifiedElement {
  return {
    elementId: el.elementId,
    page: el.page,
    type: el.elementKind ?? el.type ?? el.elementType,
    risk,
    visible: el.visible,
    interactive: el.interactive,
    locatorStable: el.locatorStable ?? (el.locator ? true : el.locator === null ? false : null),
  };
}

/**
 * Stage 2 — Classification.
 * Labels pages and elements from observed evidence only.
 */
export function classifyIntelligence(
  artifacts: IntelligenceArtifacts,
  generatedAt: string = new Date().toISOString()
): IntelligenceClassification {
  const seedUrl = artifacts.pageMap?.seedUrl ?? artifacts.discovery?.seedUrl ?? artifacts.uiInventory?.seedUrl ?? null;
  const byKind = emptyKindCounts();
  const pages: ClassifiedPage[] = [];

  const sourcePages: Array<PageMapEntry | (PageMapEntry & { fromDiscovery?: true })> =
    artifacts.pageMap?.pages ??
    (artifacts.discovery?.pages.map((page) => ({
      url: page.url,
      route: (() => {
        try {
          const parsed = new URL(page.finalUrl ?? page.url);
          return `${parsed.pathname}${parsed.search}` || '/';
        } catch {
          return page.url;
        }
      })(),
      title: page.title,
      status: page.status,
      ok: page.ok,
      depth: page.depth,
      h1s: page.h1s,
      applicableTestTypes: ['page-sanity'] as PageMapEntry['applicableTestTypes'],
      access: page.access,
      error: page.error,
      isAutoindex: page.isAutoindex,
      authDiscovery: page.authDiscovery,
    })) ?? []);

  for (const page of sourcePages) {
    const { kind, evidence } = classifyPageKind(page, {
      seedUrl,
      elements: elementsOn(page.url, artifacts),
      discoveryPage: discoveryPageFor(page.url, artifacts),
    });
    byKind[kind] += 1;
    pages.push({
      url: page.url,
      route: page.route,
      kind,
      access: page.access ?? null,
      evidence,
      title: page.title,
      status: page.status,
    });
  }

  const riskById = new Map(
    (artifacts.inventory?.elements ?? []).map((el) => [el.elementId, el.risk] as const)
  );
  const elements = (artifacts.uiInventory?.elements ?? []).map((el) =>
    classifyElement(el, riskById.get(el.elementId) ?? null)
  );

  return { generatedAt, pages, elements, byKind };
}
