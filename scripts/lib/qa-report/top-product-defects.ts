import type { ProductDefectSummary } from '../../failures/product-defects';

export const NO_PRODUCT_DEFECTS_TEXT = 'No product defects detected in this run';

export const TOP_DEFECT_HEADERS = ['Defect', 'Affected URLs', 'Affected browsers', 'Severity'];

/** First three URLs, then a count — a defect on every page would otherwise fill the table. */
export function summarizeUrls(urls: string[], shown = 3): string {
  if (urls.length === 0) return 'n/a';
  const head = urls.slice(0, shown).join(', ');
  return urls.length > shown ? `${head} (+${urls.length - shown} more)` : head;
}

/** Rows for the Layer 1 "Top product defects" table; empty when there are none. */
export function topDefectRows(summary: ProductDefectSummary): string[][] {
  return summary.top.map((group) => [
    group.title,
    summarizeUrls(group.urls),
    group.browsers.join(', ') || 'not browser-specific',
    group.severity,
  ]);
}

/** One line saying how many groups exist beyond the ones shown. */
export function topDefectsFootnote(summary: ProductDefectSummary): string {
  const more = summary.groupCount - summary.top.length;
  return more > 0
    ? `Showing the top ${summary.top.length} of ${summary.groupCount} distinct product defects, ranked by severity then affected URLs. The full list is in the Failure Analysis section.`
    : `${summary.groupCount} distinct product defect(s), ranked by severity then affected URLs.`;
}
