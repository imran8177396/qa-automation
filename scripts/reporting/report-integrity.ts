import type { FindingsCatalog, FindingRecord } from './findings-catalog';

export interface ReportIntegrityInput {
  catalog: FindingsCatalog;
  /** Status counts shown in the summary that must match finding rows. */
  summaryByStatus?: Record<string, number> | null;
  publishedFindingIds?: string[];
}

export interface ReportIntegrityResult {
  ok: boolean;
  failures: string[];
}

function countsMatch(findings: FindingRecord[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const finding of findings) counts[finding.status] = (counts[finding.status] ?? 0) + 1;
  return counts;
}

/**
 * Publication gate. A captured artifact must have a path. Summary status
 * counts must match finding rows. Published ids must be the catalog ids.
 */
export function validateReportIntegrity(input: ReportIntegrityInput): ReportIntegrityResult {
  const failures: string[] = [];
  const findings = input.catalog.findings;
  const counted = countsMatch(findings);
  if (input.catalog.summary.findingCount !== findings.length) {
    failures.push(`Summary finding count ${input.catalog.summary.findingCount} does not match ${findings.length} records.`);
  }
  for (const [status, count] of Object.entries(input.catalog.summary.byStatus)) {
    if ((counted[status] ?? 0) !== count) {
      failures.push(`Summary status ${status} is ${count}; finding rows have ${counted[status] ?? 0}.`);
    }
  }
  if (input.summaryByStatus) {
    for (const [status, count] of Object.entries(input.summaryByStatus)) {
      if ((counted[status] ?? 0) !== count) {
        failures.push(`Published summary ${status}=${count} does not match finding rows ${counted[status] ?? 0}.`);
      }
    }
  }
  const uniqueFailed = new Set(findings.filter((row) => row.status === 'FAILED_PRODUCT').map((row) => row.testCaseId)).size;
  if (uniqueFailed !== input.catalog.summary.uniqueFailedTestCases) {
    failures.push('Unique failed test-case count does not match FAILED_PRODUCT finding records.');
  }
  const assertionCount = findings.reduce((sum, row) => sum + row.assertionFailureCount, 0);
  if (assertionCount !== input.catalog.summary.assertionFailureCount) {
    failures.push('Assertion-failure count does not match the finding records.');
  }
  const ids = new Set<string>();
  for (const finding of findings) {
    if (ids.has(finding.findingId)) failures.push(`Duplicate finding id ${finding.findingId}.`);
    ids.add(finding.findingId);
    for (const item of finding.evidence) {
      if (item.availability === 'captured' && !item.path?.trim()) {
        failures.push(`Finding ${finding.findingId} marks ${item.kind} captured without a path.`);
      }
    }
  }
  if (input.publishedFindingIds) {
    const published = [...input.publishedFindingIds].sort();
    const expected = [...ids].sort();
    if (published.join('\n') !== expected.join('\n')) {
      failures.push('Published finding ids do not match the canonical catalog.');
    }
  }
  return { ok: failures.length === 0, failures };
}
