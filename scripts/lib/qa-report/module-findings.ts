/** Findings live in summary.findings or in the module findings.json. An empty summary array is not "no findings" when the file has rows. */

export function recordedFindings<T>(summaryFindings: T[] | undefined | null, file: { findings?: T[] } | null): T[] {
  if (summaryFindings && summaryFindings.length > 0) return summaryFindings;
  return file?.findings ?? [];
}

export function findingCountGap(declared: number | undefined, rows: number): string | null {
  if (declared == null) return null;
  if (declared === rows) return null;
  return `Summary failure count is ${declared}; the findings file has ${rows} FAIL row(s). Counts were not rewritten.`;
}
