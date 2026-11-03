/** Caps for the PDF copy of the master report. The HTML, DOCX and JSON reports are never trimmed. */
export const PDF_MAX_FINDINGS = 150;
export const PDF_MAX_IMAGES = 60;

/** Statuses that describe work that did not run or does not apply. They are not defects, so the PDF only counts them. */
const NON_ACTIONABLE_STATUSES = new Set([
  'BLOCKED',
  'NOT_APPLICABLE',
  'NOT_EXECUTED',
  'NOT_TESTED',
  'NOT_RUN',
  'NOT_AVAILABLE',
  'SKIPPED',
]);

const PRIORITY = ['FAILED_PRODUCT', 'ERROR_AUTOMATION', 'NEEDS_REVIEW'];

export interface FindingPlan {
  /** Same length as the input: true when the finding card stays in the PDF. */
  keep: boolean[];
  /** Omitted findings by status, in descending count order. */
  omitted: Array<{ status: string; count: number }>;
  omittedTotal: number;
}

function rank(status: string): number {
  const index = PRIORITY.indexOf(status);
  return index === -1 ? PRIORITY.length : index;
}

/**
 * Decide which finding cards stay in the PDF. Non-actionable statuses are always omitted; actionable ones are kept
 * by priority (product failures first) up to `max`, and the kept cards stay in their original document order.
 */
export function planFindingsForPdf(statuses: string[], max: number = PDF_MAX_FINDINGS): FindingPlan {
  const keep = statuses.map(() => false);
  const eligible = statuses
    .map((status, index) => ({ status, index }))
    .filter((row) => !NON_ACTIONABLE_STATUSES.has(row.status))
    .sort((a, b) => rank(a.status) - rank(b.status) || a.index - b.index);
  for (const row of eligible.slice(0, Math.max(0, max))) keep[row.index] = true;

  const counts = new Map<string, number>();
  statuses.forEach((status, index) => {
    if (!keep[index]) counts.set(status, (counts.get(status) ?? 0) + 1);
  });
  const omitted = [...counts.entries()]
    .map(([status, count]) => ({ status, count }))
    .sort((a, b) => b.count - a.count || a.status.localeCompare(b.status));
  return { keep, omitted, omittedTotal: omitted.reduce((sum, row) => sum + row.count, 0) };
}

export function findingsOmissionNote(plan: FindingPlan, total: number): string {
  const detail = plan.omitted.map((row) => `${row.count} ${row.status}`).join(', ');
  return `Showing ${total - plan.omittedTotal} of ${total} findings in this PDF (${detail} omitted). The complete list is in the HTML and JSON reports.`;
}

/** Evidence lists (screenshot / trace / log links) are capped like tables are: this many entries per list. */
export const PDF_MAX_LIST_ITEMS = 40;

export function listOmissionNote(total: number, max: number = PDF_MAX_LIST_ITEMS): string | null {
  return total > max
    ? `Showing ${max} of ${total} evidence entries in this PDF. All entries are in the HTML and JSON reports.`
    : null;
}

export function imagesOmissionNote(total: number, max: number = PDF_MAX_IMAGES): string | null {
  return total > max
    ? `Showing ${max} of ${total} screenshots in this PDF. All screenshots are in the HTML report.`
    : null;
}
