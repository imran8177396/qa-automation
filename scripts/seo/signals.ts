import { parseHtml } from '../lib/html-snapshot';

export interface SeoImageSignal {
  src: string;
  alt: string;
  hasAlt: boolean;
  decorative: boolean;
}

export interface SeoJsonLdSignal {
  valid: boolean;
  types: string[];
  error?: string;
}

export interface SeoHreflangSignal {
  lang: string;
  href: string;
}

export interface PageSignals {
  source: 'initial-html' | 'rendered-dom' | 'discovery-dom';
  title: string | null;
  metaDescription: string | null;
  canonical: string | null;
  robotsMeta: string | null;
  googlebotMeta: string | null;
  hreflang: SeoHreflangSignal[];
  jsonLd: SeoJsonLdSignal[];
  openGraph: { title: string | null; description: string | null; image: string | null };
  twitter: { card: string | null; title: string | null; description: string | null };
  headings: Array<{ level: string; text: string }>;
  h1s: string[];
  images: SeoImageSignal[];
  internalLinkCount: number;
  externalLinkCount: number;
  nofollowCount: number;
  viewport: string | null;
  htmlLang: string | null;
  wordCount: number;
  paginationNext: string | null;
  paginationPrev: string | null;
  looksLikeHtmlSitemap: boolean;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .trim();
}

function attr(tag: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = tag.match(re);
  if (!match) return null;
  return decodeEntities(match[2] ?? match[3] ?? match[4] ?? '');
}

function metaBy(html: string, key: string, attrName: 'name' | 'property'): string | null {
  const re = /<meta\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const tag = match[0];
    const named = attr(tag, attrName);
    if (!named || named.toLowerCase() !== key.toLowerCase()) continue;
    const content = attr(tag, 'content');
    return content && content.trim() ? content.trim() : null;
  }
  return null;
}

function collectTypes(value: unknown, into: string[]): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) collectTypes(item, into);
    return;
  }
  const record = value as Record<string, unknown>;
  const typeValue = record['@type'];
  if (typeof typeValue === 'string' && typeValue.trim()) into.push(typeValue.trim());
  else if (Array.isArray(typeValue)) {
    for (const item of typeValue) {
      if (typeof item === 'string' && item.trim()) into.push(item.trim());
    }
  }
  for (const nested of Object.values(record)) collectTypes(nested, into);
}

export function extractJsonLd(html: string): SeoJsonLdSignal[] {
  const blocks: SeoJsonLdSignal[] = [];
  const re = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const raw = match[1].trim();
    if (!raw) {
      blocks.push({ valid: false, types: [], error: 'empty JSON-LD script' });
      continue;
    }
    try {
      const parsed = JSON.parse(raw) as unknown;
      const types: string[] = [];
      collectTypes(parsed, types);
      blocks.push({ valid: true, types: [...new Set(types)] });
    } catch (error) {
      blocks.push({
        valid: false,
        types: [],
        error: error instanceof Error ? error.message : 'invalid JSON',
      });
    }
  }
  return blocks;
}

function extractHreflang(html: string): SeoHreflangSignal[] {
  const rows: SeoHreflangSignal[] = [];
  const re = /<link\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const tag = match[0];
    const rel = (attr(tag, 'rel') ?? '').toLowerCase();
    if (!rel.split(/\s+/).includes('alternate')) continue;
    const lang = attr(tag, 'hreflang');
    const href = attr(tag, 'href');
    if (!lang || !href) continue;
    rows.push({ lang, href });
  }
  return rows;
}

function linkRel(html: string, relName: string): string | null {
  const re = /<link\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const tag = match[0];
    const rel = (attr(tag, 'rel') ?? '').toLowerCase();
    if (!rel.split(/\s+/).includes(relName)) continue;
    return attr(tag, 'href');
  }
  return null;
}

export function extractSeoSignals(
  html: string,
  source: PageSignals['source'],
  pageUrl: string
): PageSignals {
  const parsed = parseHtml(html);
  const images: SeoImageSignal[] = [];
  const imgRe = /<img\b[^>]*>/gi;
  let imgMatch: RegExpExecArray | null;
  while ((imgMatch = imgRe.exec(html)) !== null) {
    const tag = imgMatch[0];
    const hasAlt = /\balt\s*=/i.test(tag);
    const alt = hasAlt ? (attr(tag, 'alt') ?? '') : '';
    const role = (attr(tag, 'role') ?? '').toLowerCase();
    const hidden = (attr(tag, 'aria-hidden') ?? '').toLowerCase();
    const decorative = (hasAlt && alt.trim() === '') || role === 'presentation' || role === 'none' || hidden === 'true';
    images.push({ src: attr(tag, 'src') ?? '', alt, hasAlt, decorative });
  }

  let internalLinkCount = 0;
  let externalLinkCount = 0;
  let nofollowCount = 0;
  const anchorRe = /<a\b[^>]*>/gi;
  let anchor: RegExpExecArray | null;
  let origin = '';
  try {
    origin = new URL(pageUrl).origin;
  } catch {
    origin = '';
  }
  while ((anchor = anchorRe.exec(html)) !== null) {
    const tag = anchor[0];
    const href = attr(tag, 'href');
    if (!href || href.startsWith('#') || href.toLowerCase().startsWith('javascript:')) continue;
    const rel = (attr(tag, 'rel') ?? '').toLowerCase();
    if (rel.split(/\s+/).includes('nofollow')) nofollowCount += 1;
    try {
      const resolved = new URL(href, pageUrl);
      if (origin && resolved.origin === origin) internalLinkCount += 1;
      else externalLinkCount += 1;
    } catch {
      /* skip unresolvable href */
    }
  }

  const h1s = parsed.headings.filter((row) => row.level === 'h1' && row.text.trim()).map((row) => row.text.trim());
  const title = parsed.title;
  const pathName = (() => {
    try {
      return new URL(pageUrl).pathname;
    } catch {
      return pageUrl;
    }
  })();
  const looksLikeHtmlSitemap =
    /sitemap/i.test(pathName) || /sitemap/i.test(title ?? '') || /sitemap/i.test(h1s.join(' '));

  return {
    source,
    title,
    metaDescription: parsed.metaDescription,
    canonical: parsed.canonicalUrl,
    robotsMeta: parsed.robotsMeta,
    googlebotMeta: metaBy(html, 'googlebot', 'name'),
    hreflang: extractHreflang(html),
    jsonLd: extractJsonLd(html),
    openGraph: {
      title: parsed.ogTitle,
      description: parsed.ogDescription,
      image: parsed.ogImage,
    },
    twitter: {
      card: metaBy(html, 'twitter:card', 'name'),
      title: metaBy(html, 'twitter:title', 'name'),
      description: metaBy(html, 'twitter:description', 'name'),
    },
    headings: parsed.headings,
    h1s,
    images,
    internalLinkCount,
    externalLinkCount,
    nofollowCount,
    viewport: metaBy(html, 'viewport', 'name'),
    htmlLang: html.match(/<html\b[^>]*>/i)?.[0] ? attr(html.match(/<html\b[^>]*>/i)![0], 'lang') : null,
    wordCount: parsed.visibleText.split(/\s+/).filter(Boolean).length,
    paginationNext: linkRel(html, 'next'),
    paginationPrev: linkRel(html, 'prev'),
    looksLikeHtmlSitemap,
  };
}

export function headExcerpt(html: string): string {
  const head = html.match(/<head\b[\s\S]*?<\/head>/i)?.[0] ?? html.slice(0, 2000);
  return head.slice(0, 4000);
}

export function relevantHeaders(headers: Record<string, string>): Record<string, string> {
  const keep = ['content-type', 'x-robots-tag', 'location', 'link', 'content-language'];
  const out: Record<string, string> = {};
  for (const key of keep) {
    const value = headers[key] ?? headers[key.toLowerCase()];
    if (value) out[key] = value.slice(0, 500);
  }
  return out;
}
