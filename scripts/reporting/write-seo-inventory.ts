import path from 'path';
import { writeJson } from '../discovery/write-json';
import { PATHS } from '../lib/paths';
import { buildSeoViews, type SeoRow } from '../lib/qa-report/seo-security-views';

/**
 * Writes the per-page SEO metadata inventory (title, description, headings and similar non-defect rows) beside
 * reports/seo/results.json, which is left untouched. The report renders only the defects and a coverage summary.
 */
export function writeSeoInventory(rows: SeoRow[]): string | null {
  if (rows.length === 0) return null;
  const file = path.join(PATHS.reports.seo, 'inventory.json');
  const inventory = buildSeoViews(rows).inventory;
  writeJson(file, {
    generatedAt: new Date().toISOString(),
    source: 'reports/seo/results.json',
    note: 'Metadata inventory rows that are not defects. Severities are copied unchanged from the SEO results.',
    count: inventory.length,
    rows: inventory,
  });
  return file;
}
