/**
 * Dark colour-scheme check: does the page respond to prefers-color-scheme, and is text still readable when it does.
 * Pure functions (unit-tested) plus the in-page sampler; the spec only opens the page and applies the verdict.
 */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export function parseCssColor(value: string): Rgba | null {
  const match = /^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(value.trim());
  if (!match) return null;
  const alphaText = match[4];
  const alpha = alphaText === undefined ? 1 : alphaText.endsWith('%') ? Number.parseFloat(alphaText) / 100 : Number.parseFloat(alphaText);
  return { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]), a: alpha };
}

/** `top` painted over an opaque `bottom`. */
export function compositeOver(top: Rgba, bottom: Rgba): Rgba {
  const a = top.a + bottom.a * (1 - top.a);
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const mix = (t: number, b: number) => (t * top.a + b * bottom.a * (1 - top.a)) / a;
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a };
}

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminance(color: Rgba): number {
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

/** WCAG contrast ratio between two opaque colours (1 to 21). */
export function contrastRatio(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** One visible text element as measured in the page. `backgrounds` runs from the element up to the root. */
export interface TextSample {
  tag: string;
  text: string;
  color: string;
  backgrounds: string[];
  /** An ancestor paints an image or gradient behind the text, so the real background cannot be computed. */
  imageBehind: boolean;
  fontSizePx: number;
  fontWeight: number;
}

export interface SchemeSample {
  samples: TextSample[];
  signature: string;
}

/** Large text (WCAG): at least 24px, or 18.66px and bold. */
export function isLargeText(fontSizePx: number, fontWeight: number): boolean {
  return fontSizePx >= 24 || (fontSizePx >= 18.66 && fontWeight >= 700);
}

export interface ContrastOffender {
  tag: string;
  text: string;
  ratio: number;
  required: number;
}

export interface SchemeVerdict {
  status: 'PASS' | 'FAIL' | 'NOT_APPLICABLE' | 'NOT_TESTED';
  detail: string;
  offenders: ContrastOffender[];
}

/** The opaque colour behind a sample, or null when it cannot be computed. */
export function effectiveBackground(sample: TextSample): Rgba | null {
  if (sample.imageBehind) return null;
  let result: Rgba | null = null;
  for (const raw of [...sample.backgrounds].reverse()) {
    const color = parseCssColor(raw);
    if (!color || color.a === 0) continue;
    result = result ? compositeOver(color, result) : color;
  }
  return result && result.a >= 0.999 ? result : null;
}

const MIN_MEASURED = 5;
const MAX_OFFENDERS_LISTED = 5;

/**
 * NOT_APPLICABLE when the dark preference changes nothing; NOT_TESTED when too few text elements could be measured
 * (never PASS on no evidence); FAIL when readable-text contrast falls below WCAG AA; otherwise PASS.
 */
export function judgeDarkScheme(light: SchemeSample, dark: SchemeSample): SchemeVerdict {
  if (light.signature === dark.signature) {
    return {
      status: 'NOT_APPLICABLE',
      detail: 'The page looks the same with the dark colour-scheme preference, so it does not define a dark appearance.',
      offenders: [],
    };
  }
  const offenders: ContrastOffender[] = [];
  let measured = 0;
  for (const sample of dark.samples) {
    const foreground = parseCssColor(sample.color);
    const background = effectiveBackground(sample);
    if (!foreground || !background || foreground.a < 0.999) continue;
    measured += 1;
    const ratio = contrastRatio(foreground, background);
    const required = isLargeText(sample.fontSizePx, sample.fontWeight) ? 3 : 4.5;
    if (ratio < required) offenders.push({ tag: sample.tag, text: sample.text, ratio: Math.round(ratio * 100) / 100, required });
  }
  if (measured < MIN_MEASURED) {
    return {
      status: 'NOT_TESTED',
      detail: `Only ${measured} text element(s) had a computable solid background in dark mode (need ${MIN_MEASURED}); contrast was not judged.`,
      offenders: [],
    };
  }
  if (offenders.length > 0) {
    const listed = offenders
      .slice(0, MAX_OFFENDERS_LISTED)
      .map((row) => `${row.tag} "${row.text}" ${row.ratio}:1 (needs ${row.required}:1)`)
      .join('; ');
    return {
      status: 'FAIL',
      detail: `${offenders.length} of ${measured} measured text elements are below WCAG AA contrast in dark mode: ${listed}`,
      offenders,
    };
  }
  return { status: 'PASS', detail: `${measured} measured text elements meet WCAG AA contrast in dark mode.`, offenders: [] };
}

/** In-page sampler (a string, so no compiler helpers are injected). Returns a SchemeSample. */
export const COLLECT_SCHEME_SAMPLE = `(() => {
  const out = [];
  const signature = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
  let node = walker.currentNode;
  while (node && out.length < 150) {
    node = walker.nextNode();
    if (!node) break;
    const el = node;
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'PATH'].includes(el.tagName.toUpperCase())) continue;
    const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent || '').join(' ').replace(/\\s+/g, ' ').trim();
    if (!own) continue;
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    if (style.display === 'none' || style.visibility === 'hidden' || box.width === 0 || box.height === 0) continue;
    const backgrounds = [];
    let imageBehind = false;
    for (let p = el; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      backgrounds.push(s.backgroundColor);
      if (s.backgroundImage && s.backgroundImage !== 'none') imageBehind = true;
    }
    out.push({
      tag: el.tagName.toLowerCase(),
      text: own.slice(0, 30),
      color: style.color,
      backgrounds,
      imageBehind,
      fontSizePx: parseFloat(style.fontSize) || 0,
      fontWeight: parseInt(style.fontWeight, 10) || 400,
    });
    signature.push(style.color + '|' + backgrounds.join('>'));
  }
  const root = getComputedStyle(document.documentElement).backgroundColor + '|' + getComputedStyle(document.body).backgroundColor;
  return { samples: out, signature: root + '#' + signature.join(';') };
})()`;
