import type { ApiInventory } from '../discovery/api-observe';
import type { DiscoveredPage } from '../discovery/types';
import type { PageMap } from '../discovery/page-map';
import type { UiElementRecord } from '../discovery/ui-scan';
import type { WorkflowInventory } from '../discovery/workflows';
import type { IntelligenceArtifacts } from './load-artifacts';

export interface TextHit {
  url: string;
  text: string;
  field: 'title' | 'heading' | 'link' | 'accessibleName' | 'meta';
}

export interface SiteSignalBag {
  seedUrl: string | null;
  host: string | null;
  pageCount: number;
  truncated: boolean;
  routes: string[];
  titles: TextHit[];
  headings: TextHit[];
  links: TextHit[];
  names: TextHit[];
  meta: TextHit[];
  inputTypes: string[];
  elementKinds: string[];
  elementTypes: string[];
  dateControls: number;
  cardOrList: number;
  passwordControls: number;
  searchControls: number;
  formCount: number;
  loginPages: number;
  gatedPages: number;
  publicOkPages: number;
  apiPaths: string[];
  sitemapObserved: boolean;
  robotsMeta: string[];
  hasUiInventory: boolean;
  hasDiscovery: boolean;
  hasPageMap: boolean;
  hasApiInventory: boolean;
}

export function pathOf(routeOrUrl: string): string {
  try {
    if (/^https?:\/\//i.test(routeOrUrl)) return new URL(routeOrUrl).pathname || '/';
    return routeOrUrl.split('?')[0] || '/';
  } catch {
    return routeOrUrl;
  }
}

export function pathMatches(path: string, pattern: RegExp): boolean {
  const normalized = path.toLowerCase();
  if (pattern.test(normalized)) return true;
  return normalized.split('/').some((segment) => segment.length > 0 && pattern.test(segment));
}

export function collectSiteSignals(artifacts: IntelligenceArtifacts): SiteSignalBag {
  const seedUrl = artifacts.pageMap?.seedUrl ?? artifacts.discovery?.seedUrl ?? artifacts.uiInventory?.seedUrl ?? null;
  let host: string | null = null;
  if (seedUrl) {
    try {
      host = new URL(seedUrl).hostname;
    } catch {
      host = null;
    }
  }

  const pages: Array<Pick<DiscoveredPage, 'url' | 'finalUrl' | 'title' | 'h1s' | 'headings' | 'metaDescription' | 'robotsMeta' | 'ogTitle' | 'formCount' | 'access' | 'isAutoindex' | 'authDiscovery' | 'status' | 'ok' | 'outboundLinks'>> =
    artifacts.discovery?.pages ??
    (artifacts.pageMap?.pages.map((page) => ({
      url: page.url,
      finalUrl: page.finalUrl,
      title: page.title,
      h1s: page.h1s,
      headings: page.headings,
      metaDescription: null,
      robotsMeta: null,
      ogTitle: null,
      formCount: 0,
      access: page.access,
      isAutoindex: page.isAutoindex,
      authDiscovery: page.authDiscovery,
      status: page.status,
      ok: page.ok,
      outboundLinks: undefined,
    })) ?? []);

  const titles: TextHit[] = [];
  const headings: TextHit[] = [];
  const links: TextHit[] = [];
  const meta: TextHit[] = [];
  const robotsMeta: string[] = [];
  const routes: string[] = [];
  let formCount = 0;
  let loginPages = 0;
  let gatedPages = 0;
  let publicOkPages = 0;
  let sitemapObserved = false;

  for (const page of pages) {
    const url = page.finalUrl ?? page.url;
    const route = pathOf(url);
    routes.push(route);
    if (/sitemap\.xml$/i.test(route) || /robots\.txt$/i.test(route)) sitemapObserved = true;
    if (page.title?.trim()) titles.push({ url, text: page.title, field: 'title' });
    for (const h1 of page.h1s ?? []) {
      if (h1.trim()) headings.push({ url, text: h1, field: 'heading' });
    }
    for (const heading of page.headings ?? []) {
      if (heading.text.trim()) headings.push({ url, text: heading.text, field: 'heading' });
    }
    for (const link of page.outboundLinks ?? []) {
      if (link.text.trim()) links.push({ url, text: link.text, field: 'link' });
    }
    if (page.metaDescription?.trim()) meta.push({ url, text: page.metaDescription, field: 'meta' });
    if (page.ogTitle?.trim()) meta.push({ url, text: page.ogTitle, field: 'meta' });
    if (page.robotsMeta?.trim()) robotsMeta.push(page.robotsMeta);
    formCount += page.formCount ?? 0;
    const auth = page.authDiscovery;
    if (auth?.pageType === 'LOGIN_PAGE' || auth?.evidence.loginFormObserved || auth?.evidence.passwordInput) {
      loginPages += 1;
    }
    if (page.access === 'gated') gatedPages += 1;
    if ((page.ok || page.status === 200) && page.access !== 'gated' && page.access !== 'error') publicOkPages += 1;
  }

  const pageMap: PageMap | null = artifacts.pageMap;
  if (pageMap) {
    for (const route of pageMap.routes) routes.push(pathOf(route.path));
    for (const nav of pageMap.navigation) {
      if (nav.linkText.trim()) links.push({ url: nav.from, text: nav.linkText, field: 'link' });
      routes.push(pathOf(nav.to));
    }
  }

  const elements: UiElementRecord[] = artifacts.uiInventory?.elements ?? [];
  const names: TextHit[] = [];
  const inputTypes: string[] = [];
  const elementKinds: string[] = [];
  const elementTypes: string[] = [];
  let dateControls = 0;
  let cardOrList = 0;
  let passwordControls = 0;
  let searchControls = 0;

  for (const el of elements) {
    const name = (el.accessibleName ?? el.label ?? '').trim();
    if (name) names.push({ url: el.page, text: name, field: 'accessibleName' });
    if (el.inputType) inputTypes.push(el.inputType);
    if (el.elementKind) elementKinds.push(el.elementKind);
    elementTypes.push(el.elementType);
    if (
      el.inputType === 'date' ||
      el.inputType === 'datetime-local' ||
      el.elementKind === 'date-input' ||
      el.elementKind === 'date-picker' ||
      el.elementKind === 'datetime-input'
    ) {
      dateControls += 1;
    }
    if (el.elementType === 'card' || el.elementType === 'list' || el.elementKind === 'card' || el.elementKind === 'list') {
      cardOrList += 1;
    }
    if (el.inputType === 'password' || el.elementKind === 'password-input') passwordControls += 1;
    if (el.elementType === 'search' || el.inputType === 'search' || el.elementKind === 'search-field') searchControls += 1;
  }

  const api: ApiInventory | null = artifacts.apiInventory ?? null;
  const apiPaths = (api?.calls ?? []).map((call) => pathOf(call.url));

  const workflows: WorkflowInventory | null = artifacts.workflowInventory ?? null;
  if (workflows) {
    for (const wf of workflows.workflows) {
      if (wf.kind === 'authentication') loginPages = Math.max(loginPages, 1);
    }
  }

  return {
    seedUrl,
    host,
    pageCount: pages.length,
    truncated: artifacts.pageMap?.truncated ?? artifacts.discovery?.truncated ?? false,
    routes: [...new Set(routes)],
    titles,
    headings,
    links,
    names,
    meta,
    inputTypes,
    elementKinds,
    elementTypes,
    dateControls,
    cardOrList,
    passwordControls,
    searchControls,
    formCount,
    loginPages,
    gatedPages,
    publicOkPages,
    apiPaths: [...new Set(apiPaths)],
    sitemapObserved,
    robotsMeta,
    hasUiInventory: Boolean(artifacts.uiInventory),
    hasDiscovery: Boolean(artifacts.discovery),
    hasPageMap: Boolean(artifacts.pageMap),
    hasApiInventory: Boolean(artifacts.apiInventory),
  };
}

export function textsOnNonHome(hits: TextHit[], seedUrl: string | null): TextHit[] {
  return hits.filter((hit) => {
    const path = pathOf(hit.url);
    if (path === '/' || path === '') return false;
    if (seedUrl) {
      try {
        if (new URL(hit.url).href === new URL(seedUrl).href) return false;
      } catch {
        /* keep */
      }
    }
    return true;
  });
}
