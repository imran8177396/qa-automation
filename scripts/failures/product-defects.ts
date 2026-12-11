import type { ClassifiedFailure } from './types';

/**
 * Product defects: failures that name a product behaviour rather than a baseline, timeout or tooling problem.
 * A failure is a product defect when it is an ASSERTION_FAILURE, is not a missing baseline, and the spec is not
 * an engine self-test (tests/engine-health/).
 */
export type ProductDefectCategory = 'security' | 'accessibility' | 'functional' | 'cosmetic';
export type ProductDefectSeverity = 'High' | 'Medium' | 'Low';

export interface ProductDefectGroup {
  /** Stable key: same defect on different pages or browsers shares it. */
  fingerprint: string;
  title: string;
  category: ProductDefectCategory;
  severity: ProductDefectSeverity;
  urls: string[];
  browsers: string[];
  /** Raw failure rows folded into this group. */
  occurrences: number;
}

export interface ProductDefectSummary {
  /** Distinct defect groups (fingerprints). */
  groupCount: number;
  top: ProductDefectGroup[];
}

export const TOP_PRODUCT_DEFECT_LIMIT = 5;

const SELF_TEST_PATH = /(^|[\\/])tests[\\/]engine-health[\\/]/i;

export function isProductDefect(row: Pick<ClassifiedFailure, 'classification' | 'testId' | 'evidence'>): boolean {
  if (row.classification !== 'ASSERTION_FAILURE') return false;
  const spec = `${row.evidence?.specFile ?? ''} ${row.testId}`;
  return !SELF_TEST_PATH.test(spec);
}

const SECURITY_TEXT =
  /noopener|noreferrer|content-security-policy|strict-transport-security|x-content-type-options|referrer-policy|permissions-policy|clickjacking|x-frame-options|frame-ancestors/i;

/** Fixed category rules: the test's source or spec first, then well-known security wording. */
export function defectCategory(row: ClassifiedFailure): ProductDefectCategory {
  const spec = (row.evidence?.specFile ?? row.testId).toLowerCase();
  const text = `${row.title} ${row.evidenceExcerpt}`;
  if (row.source === 'security' || SECURITY_TEXT.test(text)) return 'security';
  if (row.source === 'accessibility' || /(^|[\\/])(axe|keyboard|structure)\.spec\.ts/.test(spec)) return 'accessibility';
  if (row.source === 'responsive' || row.source === 'visual' || /responsive|layout/.test(spec)) return 'cosmetic';
  return 'functional';
}

/** Severity is inferred from the category; accessibility is refined by the impact the tool itself reported. */
export function defectSeverity(category: ProductDefectCategory, impact: string | null): ProductDefectSeverity {
  if (category === 'security') return 'High';
  if (category === 'accessibility') return impact === 'critical' || impact === 'serious' ? 'High' : 'Medium';
  if (category === 'functional') return 'Medium';
  return 'Low';
}

const SEVERITY_RANK: Record<ProductDefectSeverity, number> = { High: 3, Medium: 2, Low: 1 };

interface DefectEntry {
  rule: string;
  impact: string | null;
}

function flat(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** The distinct defect(s) a row reports. An axe row names several rules; each becomes its own entry. */
function entriesFor(row: ClassifiedFailure): DefectEntry[] {
  const text = flat(row.evidenceExcerpt);
  const axe = [...text.matchAll(/- ([a-z][a-z0-9-]+) \((critical|serious|moderate|minor)\):/g)];
  if (axe.length > 0) return axe.map((m) => ({ rule: m[1]!, impact: m[2]! }));

  const rule = /Rule: ([a-z][a-z0-9-]+)/.exec(text)?.[1];
  const impact = /Impact: (critical|serious|moderate|minor)/.exec(text)?.[1] ?? null;
  if (rule) return [{ rule, impact }];

  if (row.source === 'security') return [{ rule: row.title, impact: null }];

  const responsive = /Responsive check: ([^:]+?) Page:/.exec(text)?.[1];
  if (responsive) return [{ rule: `Responsive check: ${responsive}`, impact: null }];

  // Generic: drop the leading page path, the page-specific element index and long evidence tails.
  const cleaned = text
    .replace(/^Error:\s*/, '')
    .replace(/^\/\S*\s+/, '')
    .replace(/\[(?:non-)?footer #\d+\]\s*/, '')
    .replace(/\s*expect\(received\).*$/, '');
  return [{ rule: cleaned.slice(0, 160), impact }];
}

const PAGE_PATTERNS: RegExp[] = [
  /Page: [^()]*\((\/[^)]*)\)/,
  /axe violations on (\/\S*)/,
  /^Error:\s*(\/\S*)\s/,
  /^(\/\S*)\s/,
];

function urlFor(row: ClassifiedFailure): string {
  const text = flat(row.evidenceExcerpt);
  for (const pattern of PAGE_PATTERNS) {
    const hit = pattern.exec(pattern === PAGE_PATTERNS[3] ? row.title : text)?.[1];
    if (hit) return hit;
  }
  const fromId = /::(https?:\/\/\S+)$/.exec(row.testId)?.[1];
  if (fromId) return fromId;
  return 'n/a';
}

function browserFor(row: ClassifiedFailure): string | null {
  const project = row.evidence?.projectName;
  if (!project || project === 'NOT_AVAILABLE') return null;
  return project.split('-').at(-1) ?? project;
}

export function buildProductDefectGroups(failures: ClassifiedFailure[]): ProductDefectGroup[] {
  const groups = new Map<string, ProductDefectGroup>();
  for (const row of failures) {
    if (!isProductDefect(row)) continue;
    const category = defectCategory(row);
    const url = urlFor(row);
    const browser = browserFor(row);
    for (const entry of entriesFor(row)) {
      const fingerprint = `${category}::${entry.rule}`;
      const group =
        groups.get(fingerprint) ??
        {
          fingerprint,
          title: entry.rule,
          category,
          severity: defectSeverity(category, entry.impact),
          urls: [],
          browsers: [],
          occurrences: 0,
        };
      group.occurrences += 1;
      if (!group.urls.includes(url)) group.urls.push(url);
      if (browser && !group.browsers.includes(browser)) group.browsers.push(browser);
      groups.set(fingerprint, group);
    }
  }
  return [...groups.values()].sort(
    (a, b) =>
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
      b.urls.length - a.urls.length ||
      b.occurrences - a.occurrences ||
      a.title.localeCompare(b.title)
  );
}

export function summarizeProductDefects(
  failures: ClassifiedFailure[],
  limit = TOP_PRODUCT_DEFECT_LIMIT
): ProductDefectSummary {
  const groups = buildProductDefectGroups(failures);
  return { groupCount: groups.length, top: groups.slice(0, limit) };
}
