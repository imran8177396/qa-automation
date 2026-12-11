/**
 * Expected URL after clicking a Contact link.
 * The path comes from the page map, a discovered contact route, or the live
 * href. The fixture demo path `/contact.html` is used only for the local
 * fixture site, never as a stand-in for a live route such as `/contactUs/`.
 */

export interface ContactNavEntry {
  to: string;
  linkText: string;
  inScope?: boolean;
}

export interface ContactPageEntry {
  route?: string;
  title?: string;
  url?: string;
}

const CONTACT_LABEL = /^\s*contact(\s+us)?\s*$/i;

export function contactPathsMatch(actualPathname: string, expectedPath: string): boolean {
  return normalizeContactPath(actualPathname) === normalizeContactPath(expectedPath);
}

export function normalizeContactPath(value: string): string {
  let path = value.split('?')[0]?.split('#')[0] ?? value;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the raw path when it is not valid encoding.
  }
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return path || '/';
}

function looksLikeContactPath(path: string): boolean {
  const leaf = normalizeContactPath(path).split('/').pop() ?? '';
  return /^contact([-_.].*|us)?$/i.test(leaf);
}

function looksLikeContactTitle(title: string | undefined): boolean {
  return Boolean(title && CONTACT_LABEL.test(title.trim()));
}

function pathnameOf(href: string, base?: string): string | null {
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('#') || /^mailto:/i.test(trimmed) || /^tel:/i.test(trimmed)) {
    return null;
  }
  try {
    const url = base ? new URL(trimmed, base) : new URL(trimmed);
    return url.pathname || '/';
  } catch {
    if (trimmed.startsWith('/')) return trimmed.split('?')[0]?.split('#')[0] || '/';
    return null;
  }
}

function sameOrigin(href: string, pageUrl: string): boolean {
  try {
    return new URL(href, pageUrl).origin === new URL(pageUrl).origin;
  } catch {
    return false;
  }
}

function isDemoContactPath(path: string): boolean {
  return contactPathsMatch(path, '/contact.html');
}

function firstContactNavPath(navigation: readonly ContactNavEntry[], pageUrl?: string): string | null {
  for (const item of navigation) {
    if (item.inScope === false) continue;
    if (!CONTACT_LABEL.test(item.linkText.trim())) continue;
    if (pageUrl && !sameOrigin(item.to, pageUrl)) continue;
    const path = pathnameOf(item.to, pageUrl);
    if (path) return path;
  }
  return null;
}

function firstContactPagePath(pages: readonly ContactPageEntry[], pageUrl?: string): string | null {
  for (const page of pages) {
    const route = page.route || (page.url ? pathnameOf(page.url) : null);
    if (!route) continue;
    if (pageUrl && page.url && !sameOrigin(page.url, pageUrl)) continue;
    if (looksLikeContactPath(route) || looksLikeContactTitle(page.title)) return route;
  }
  return null;
}

/**
 * Resolve the Contact destination.
 * A discovered `/contactUs/` is returned as `/contactUs/`.
 * `/contact.html` is returned only when that path was actually discovered,
 * is the live href, or the caller allowed the local fixture fallback.
 */
export function resolveExpectedContactPath(input: {
  navigation?: readonly ContactNavEntry[];
  pages?: readonly ContactPageEntry[];
  liveHref?: string | null;
  pageUrl?: string;
  allowFixtureFallback?: boolean;
}): string | null {
  const discovered =
    firstContactNavPath(input.navigation ?? [], input.pageUrl) ??
    firstContactPagePath(input.pages ?? [], input.pageUrl);
  const live = input.liveHref ? pathnameOf(input.liveHref, input.pageUrl) : null;

  if (discovered && live && !contactPathsMatch(discovered, live)) {
    if (isDemoContactPath(discovered) && !isDemoContactPath(live)) return live;
    return discovered;
  }
  if (discovered) return discovered;
  if (live) return live;
  if (input.allowFixtureFallback) return '/contact.html';
  return null;
}
