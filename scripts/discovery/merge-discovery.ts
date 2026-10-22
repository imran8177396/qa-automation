import { normalizeUrl } from '../core/scope';
import type { DiscoveredPage, DiscoveryResult } from './types';
import { tagPageInventoryAuthentication } from './authentication-scope';

export interface MergedDiscoveryMeta {
  publicPageCount: number;
  authenticatedPageCount: number;
  mergedUniqueCount: number;
}

/** Merge authenticated pass pages into the public catalog without duplicate URLs. */
export function mergeDiscoveredPages(
  publicPages: DiscoveredPage[],
  authenticatedPages: DiscoveredPage[]
): { pages: DiscoveredPage[]; meta: MergedDiscoveryMeta } {
  const map = new Map<string, DiscoveredPage>();

  for (const page of publicPages) {
    const key = normalizeUrlKey(page.url);
    map.set(key, tagPageInventoryAuthentication(page, 'public'));
  }

  let authedNew = 0;
  for (const page of authenticatedPages) {
    const key = normalizeUrlKey(page.url);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, tagPageInventoryAuthentication(page, 'authenticated'));
      authedNew += 1;
      continue;
    }
    if (existing.access === 'gated') {
      map.set(
        key,
        tagPageInventoryAuthentication({ ...page, depth: Math.min(existing.depth, page.depth) }, 'authenticated')
      );
      authedNew += 1;
    }
  }

  return {
    pages: [...map.values()],
    meta: {
      publicPageCount: publicPages.length,
      authenticatedPageCount: authedNew,
      mergedUniqueCount: map.size,
    },
  };
}

export function mergeDiscoveryResults(
  publicResult: DiscoveryResult,
  authenticatedResult: DiscoveryResult | null,
  auth: DiscoveryResult['auth']
): DiscoveryResult {
  if (!authenticatedResult) {
    const pages = publicResult.pages.map((page) => tagPageInventoryAuthentication(page, 'public'));
    return {
      ...publicResult,
      pages,
      auth,
      authenticationDiscovery: pages
        .map((page) => page.authDiscovery)
        .filter((row): row is NonNullable<typeof row> => Boolean(row)),
    };
  }

  const { pages, meta } = mergeDiscoveredPages(publicResult.pages, authenticatedResult.pages);
  return {
    ...publicResult,
    pages,
    auth,
    pagesDiscoveredRaw: publicResult.pagesDiscoveredRaw + authenticatedResult.pagesDiscoveredRaw,
    pagesDiscoveredUnique: meta.mergedUniqueCount,
    truncated: publicResult.truncated || authenticatedResult.truncated,
    authenticationDiscovery: pages
      .map((page) => page.authDiscovery)
      .filter((row): row is NonNullable<typeof row> => Boolean(row)),
  };
}

function normalizeUrlKey(url: string): string {
  try {
    return normalizeUrl(url);
  } catch {
    return url;
  }
}
