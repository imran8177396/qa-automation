import { isAllowedByRobots, type RobotsRules } from '../core/robots';
import type { CrawlabilityStatus, IndexabilityStatus, SeoUrlInventoryRow } from './professional-types';
import type { PageSignals } from './signals';

export interface IndexabilityInput {
  url: string;
  status: number | null;
  robotsMeta: string | null;
  googlebotMeta: string | null;
  xRobotsTag: string | null;
  canonical: string | null;
  robotsDisallow: boolean | null;
  inSitemap: boolean | null;
}

export interface IndexabilityDecision {
  crawlability: CrawlabilityStatus;
  indexability: IndexabilityStatus;
  note: string;
}

function hasToken(value: string | null, token: string): boolean {
  if (!value) return false;
  return value
    .toLowerCase()
    .split(/[\s,]+/)
    .includes(token);
}

function normalizeComparable(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    if (parsed.pathname !== '/' && parsed.pathname.endsWith('/')) {
      parsed.pathname = parsed.pathname.replace(/\/+$/, '');
    }
    return parsed.href;
  } catch {
    return url;
  }
}

export function classifyIndexability(input: IndexabilityInput): IndexabilityDecision {
  if (input.status == null) {
    return {
      crawlability: 'NOT_FETCHED',
      indexability: 'UNKNOWN',
      note: 'No HTTP status was recorded, so indexability was not guessed.',
    };
  }

  const crawlability: CrawlabilityStatus =
    input.robotsDisallow == null ? 'UNKNOWN' : input.robotsDisallow ? 'BLOCKED_BY_ROBOTS' : 'CRAWLABLE';

  if (input.status >= 500) {
    return {
      crawlability,
      indexability: 'UNKNOWN',
      note: `HTTP ${input.status} prevented an indexability judgment.`,
    };
  }

  if (input.status === 401 || input.status === 403) {
    return {
      crawlability,
      indexability: 'REQUIRES_REVIEW',
      note: `HTTP ${input.status} — the URL may be intentionally gated. It was not marked as an indexing defect.`,
    };
  }

  if (input.status === 404 || input.status === 410) {
    return {
      crawlability,
      indexability: 'NON_INDEXABLE',
      note: `HTTP ${input.status} is not an indexable document. A non-200 status alone is not an SEO defect.`,
    };
  }

  const metaNoindex = hasToken(input.robotsMeta, 'noindex') || hasToken(input.googlebotMeta, 'noindex');
  const metaIndex = hasToken(input.robotsMeta, 'index') || hasToken(input.googlebotMeta, 'index');
  const headerNoindex = hasToken(input.xRobotsTag, 'noindex');
  const headerIndex = hasToken(input.xRobotsTag, 'index');
  const noindex = metaNoindex || headerNoindex;

  if ((metaNoindex && headerIndex) || (headerNoindex && metaIndex) || (metaNoindex && metaIndex)) {
    return {
      crawlability,
      indexability: 'CONFLICTING_SIGNALS',
      note: 'Index and noindex were both observed across meta robots, googlebot, or X-Robots-Tag.',
    };
  }

  if (noindex && input.inSitemap === true) {
    return {
      crawlability,
      indexability: 'CONFLICTING_SIGNALS',
      note: 'The URL sends noindex and is also listed in a sitemap that was fetched.',
    };
  }

  if (input.robotsDisallow && input.inSitemap === true && !noindex) {
    return {
      crawlability,
      indexability: 'CONFLICTING_SIGNALS',
      note: 'robots.txt disallows the path and a fetched sitemap lists the URL.',
    };
  }

  if (crawlability === 'BLOCKED_BY_ROBOTS' && !noindex) {
    return {
      crawlability,
      indexability: 'BLOCKED',
      note: 'robots.txt disallows crawling. Indexability was not confirmed. Crawlability and indexability are recorded separately.',
    };
  }

  if (noindex) {
    return {
      crawlability,
      indexability: 'NON_INDEXABLE',
      note: 'A noindex directive was observed. That can be intentional and is not automatically a defect.',
    };
  }

  if (input.canonical) {
    let canonicalUrl = input.canonical;
    try {
      canonicalUrl = new URL(input.canonical, input.url).href;
    } catch {
      return {
        crawlability,
        indexability: 'REQUIRES_REVIEW',
        note: 'The canonical href could not be resolved.',
      };
    }
    if (normalizeComparable(canonicalUrl) !== normalizeComparable(input.url)) {
      return {
        crawlability,
        indexability: 'REQUIRES_REVIEW',
        note: 'The canonical points at a different URL. This URL was not assumed to be the indexable version.',
      };
    }
  }

  if (input.status >= 300 && input.status < 400) {
    return {
      crawlability,
      indexability: 'REQUIRES_REVIEW',
      note: `HTTP ${input.status} redirect. The redirect target was not treated as a defect by itself.`,
    };
  }

  if (input.status >= 200 && input.status < 300) {
    return {
      crawlability,
      indexability: 'INDEXABLE',
      note: 'Observable signals allow indexing. This is not Google index status and not a ranking claim.',
    };
  }

  return {
    crawlability,
    indexability: 'UNKNOWN',
    note: `HTTP ${input.status} did not map to a verified indexability status.`,
  };
}

export function robotsDisallowFor(url: string, rules: RobotsRules | null): boolean | null {
  if (!rules) return null;
  try {
    return !isAllowedByRobots(new URL(url).pathname || '/', rules);
  } catch {
    return null;
  }
}

export function classifyUrlRole(input: {
  url: string;
  seedUrl: string;
  status: number | null;
  signals: PageSignals | null;
  inbound: number;
  truncated: boolean;
}): Pick<SeoUrlInventoryRow, 'urlClass' | 'orphan'> {
  let urlClass = 'internal-page';
  try {
    const page = new URL(input.url);
    const seed = new URL(input.seedUrl);
    const seedPath = seed.pathname.replace(/\/+$/, '') || '/';
    const pagePath = page.pathname.replace(/\/+$/, '') || '/';
    if (page.origin === seed.origin && pagePath === seedPath && page.search === seed.search) urlClass = 'homepage';
    else if (page.search) urlClass = 'query-parameter';
    else if (input.signals?.paginationNext || input.signals?.paginationPrev || /[?&]page=|\/page\/\d+/i.test(input.url)) {
      urlClass = 'pagination';
    } else if (input.signals?.looksLikeHtmlSitemap) urlClass = 'html-sitemap';
    else if (input.signals?.hreflang.some((row) => row.href === input.url)) urlClass = 'locale-variant';
  } catch {
    urlClass = 'unknown';
  }
  if (input.status != null && input.status >= 300 && input.status < 400) urlClass = 'redirect';
  if (input.status != null && input.status >= 400) urlClass = 'error';

  let orphan: SeoUrlInventoryRow['orphan'] = 'NOT_APPLICABLE';
  if (urlClass === 'homepage' || urlClass === 'error' || urlClass === 'redirect') orphan = 'NOT_APPLICABLE';
  else if (input.truncated) orphan = 'UNKNOWN';
  else if (input.inbound === 0) orphan = 'CANDIDATE';
  else orphan = 'NO';

  return { urlClass, orphan };
}
