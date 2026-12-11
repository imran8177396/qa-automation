/**
 * Report-only views over SEO and security results. They change how rows are rendered, never the results:
 * reports/seo/results.json and reports/security/results.json are not touched and severities are copied as-is.
 */
import { summarizeUrls } from './top-product-defects';

// ---------------------------------------------------------------- SEO

export interface SeoRow {
  rule: string;
  severity: string;
  page: string;
  detail: string;
}

/** Info-severity rules that still name a gap on the page (missing canonical, Open Graph or JSON-LD). */
export const SEO_DEFECT_RULES: ReadonlySet<string> = new Set(['missing-canonical', 'missing-open-graph', 'json-ld-absent']);

export function isSeoDefect(row: Pick<SeoRow, 'rule' | 'severity'>): boolean {
  return SEO_DEFECT_RULES.has(row.rule) || row.severity.toLowerCase() !== 'info';
}

export interface SeoDefectGroup {
  rule: string;
  severity: string;
  detail: string;
  pages: string[];
}

export interface SeoCoverageRow {
  rule: string;
  severity: string;
  pagesChecked: number;
  withFinding: number;
  ok: number;
}

export interface SeoViews {
  defects: SeoDefectGroup[];
  coverage: SeoCoverageRow[];
  /** Per-page metadata inventory (non-defect rows) — written to reports/seo/inventory.json, not rendered. */
  inventory: SeoRow[];
}

export function buildSeoViews(rows: SeoRow[]): SeoViews {
  const defects = new Map<string, SeoDefectGroup>();
  const coverage = new Map<string, SeoCoverageRow>();
  const inventory: SeoRow[] = [];
  for (const row of rows) {
    const defect = isSeoDefect(row);
    const cov = coverage.get(row.rule) ?? { rule: row.rule, severity: row.severity, pagesChecked: 0, withFinding: 0, ok: 0 };
    cov.pagesChecked += 1;
    if (defect) cov.withFinding += 1;
    else cov.ok += 1;
    coverage.set(row.rule, cov);
    if (!defect) {
      inventory.push(row);
      continue;
    }
    const key = `${row.rule}::${row.severity}::${row.detail}`;
    const group = defects.get(key) ?? { rule: row.rule, severity: row.severity, detail: row.detail, pages: [] };
    if (!group.pages.includes(row.page)) group.pages.push(row.page);
    defects.set(key, group);
  }
  const sev = (value: string) => ({ high: 0, medium: 1, low: 2, info: 3 }[value.toLowerCase()] ?? 4);
  return {
    defects: [...defects.values()].sort((a, b) => sev(a.severity) - sev(b.severity) || b.pages.length - a.pages.length),
    coverage: [...coverage.values()],
    inventory,
  };
}

export const SEO_DEFECT_HEADERS = ['Rule', 'Severity', 'Pages affected', 'Detail'];
export const SEO_COVERAGE_HEADERS = ['Rule', 'Severity', 'Pages checked', 'Pages with a finding', 'Pages OK'];

export function seoDefectRows(views: SeoViews): string[][] {
  return views.defects.map((g) => [g.rule, g.severity, `${g.pages.length}: ${summarizeUrls(g.pages)}`, g.detail]);
}

export function seoCoverageRows(views: SeoViews): string[][] {
  return views.coverage.map((c) => [c.rule, c.severity, String(c.pagesChecked), String(c.withFinding), String(c.ok)]);
}

// ---------------------------------------------------------------- Security

export interface SecurityControl {
  page: string;
  control: string;
  status: string;
  observed: string;
}

export interface SecurityFinding {
  status: string;
  rule: string;
  severity: string;
  page: string;
  expected: string;
  actual: string;
}

/** Controls and rules that genuinely differ by page; everything else is a server-wide setting. */
const PAGE_SPECIFIC = /cookie|directory[ -]?listing|source[ -]?map/i;

export function isPageSpecificControl(name: string): boolean {
  return PAGE_SPECIFIC.test(name);
}

const NOT_AVAILABLE = 'NOT_AVAILABLE';

/** One status for a control across pages. Mixed results show both counts and point at the per-page detail. */
export function aggregateStatus(statuses: string[]): { status: string; pages: number } {
  const real = statuses.filter((s) => s !== NOT_AVAILABLE);
  if (real.length === 0) return { status: NOT_AVAILABLE, pages: 0 };
  const counts = new Map<string, number>();
  for (const s of real) counts.set(s, (counts.get(s) ?? 0) + 1);
  if (counts.size === 1) return { status: real[0]!, pages: real.length };
  const parts = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s} ${n}`);
  return { status: `varies — ${parts.join(' / ')} (see per-page detail)`, pages: real.length };
}

export interface SecurityMatrixRow {
  control: string;
  status: string;
  pages: number;
  observed: string;
}

export interface SecurityRuleRow {
  rule: string;
  severity: string;
  status: string;
  pages: number;
}

export interface SecurityViews {
  matrix: SecurityMatrixRow[];
  rules: SecurityRuleRow[];
  /** Per-page rows for page-specific controls only. */
  perPageControls: SecurityControl[];
  perPageFindings: SecurityFinding[];
}

function distinct(values: string[]): string[] {
  return [...new Set(values.filter((v) => v && v !== NOT_AVAILABLE))];
}

export function buildSecurityViews(checklist: SecurityControl[], findings: SecurityFinding[]): SecurityViews {
  const siteControls = checklist.filter((row) => !isPageSpecificControl(row.control));
  const byControl = new Map<string, SecurityControl[]>();
  for (const row of siteControls) byControl.set(row.control, [...(byControl.get(row.control) ?? []), row]);
  const matrix: SecurityMatrixRow[] = [...byControl.entries()].map(([control, rows]) => {
    const agg = aggregateStatus(rows.map((r) => r.status));
    const observed = distinct(rows.map((r) => r.observed));
    return {
      control,
      status: agg.status,
      pages: agg.pages,
      observed: observed.length === 0 ? NOT_AVAILABLE : observed.length === 1 ? observed[0]! : 'varies — see per-page detail',
    };
  });

  const siteFindings = findings.filter((row) => !isPageSpecificControl(row.rule));
  const byRule = new Map<string, SecurityFinding[]>();
  for (const row of siteFindings) byRule.set(row.rule, [...(byRule.get(row.rule) ?? []), row]);
  const rules: SecurityRuleRow[] = [...byRule.entries()].map(([rule, rows]) => {
    const agg = aggregateStatus(rows.map((r) => r.status));
    return { rule, severity: rows[0]!.severity, status: agg.status, pages: rows.length };
  });

  return {
    matrix,
    rules,
    perPageControls: checklist.filter((row) => isPageSpecificControl(row.control)),
    perPageFindings: findings.filter((row) => isPageSpecificControl(row.rule)),
  };
}
