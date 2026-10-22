import fs from 'node:fs';
import type { CanonicalAttempt, CanonicalOutcomeStatus, CanonicalResultStore } from '../core/results/types';
import type { RunMetrics } from '../metrics/types';
import { NOT_AVAILABLE } from '../lib/suite-origin';

export const FINDINGS_SCHEMA = 'qa-findings/v1' as const;

export type EvidenceAvailability = 'captured' | 'not_captured' | 'incomplete';

export interface FindingEvidence {
  kind: string;
  path: string | null;
  availability: EvidenceAvailability;
}

export interface FindingRecord {
  findingId: string;
  projectId: string;
  runId: string;
  url: string;
  page: string;
  testCaseId: string;
  attemptId: string;
  module: string;
  severity: string;
  confidence: string;
  failureCategory: string;
  status: CanonicalOutcomeStatus;
  expected: string;
  actual: string;
  reproductionSteps: string;
  timestamp: string;
  evidence: FindingEvidence[];
  defectId: string | null;
  retestAttemptIds: string[];
  browser: string | null;
  viewport: string | null;
  assertionFailureCount: number;
}

export interface FindingsCatalog {
  schema: typeof FINDINGS_SCHEMA;
  projectId: string;
  runId: string;
  source: 'canonical-results/v1' | 'not_present';
  reason: string;
  findings: FindingRecord[];
  summary: {
    findingCount: number;
    uniqueFailedTestCases: number;
    assertionFailureCount: number;
    byStatus: Record<string, number>;
  };
}

function pageFromUrl(url: string): string {
  if (!url.trim()) return NOT_AVAILABLE;
  try {
    const parsed = new URL(url);
    return parsed.pathname || '/';
  } catch {
    return NOT_AVAILABLE;
  }
}

function countAssertions(errorMessage: string | null, status: CanonicalOutcomeStatus): number {
  if (status !== 'FAILED_PRODUCT' || !errorMessage) return 0;
  const matches = errorMessage.match(/Expected:/g);
  return matches && matches.length > 0 ? matches.length : 1;
}

export function evidenceAvailability(
  ref: { path?: string | null; available?: boolean },
  fileExists: (filePath: string) => boolean
): FindingEvidence {
  const filePath = ref.path?.trim() ? ref.path.trim() : null;
  if (!filePath || ref.available !== true) {
    return { kind: 'evidence', path: filePath, availability: 'not_captured' };
  }
  if (!fileExists(filePath)) {
    return { kind: 'evidence', path: filePath, availability: 'incomplete' };
  }
  return { kind: 'evidence', path: filePath, availability: 'captured' };
}

function findingFromAttempt(
  attempt: CanonicalAttempt,
  retestAttemptIds: string[],
  fileExists: (filePath: string) => boolean
): FindingRecord {
  const expectedMatch = attempt.errorMessage?.match(/Expected:\s*([^\n\r]+)/);
  const actualMatch = attempt.errorMessage?.match(/(?:Received|Actual):\s*([^\n\r]+)/);
  const evidence = (attempt.evidence ?? []).map((ref) => {
    const row = evidenceAvailability({ path: ref.path, available: ref.available }, fileExists);
    return { ...row, kind: ref.kind || row.kind };
  });
  if (evidence.length === 0) {
    evidence.push({ kind: 'screenshot', path: null, availability: 'not_captured' });
  }
  return {
    findingId: `FND-${attempt.attemptId}`,
    projectId: attempt.projectId,
    runId: attempt.runId,
    url: attempt.targetUrl || NOT_AVAILABLE,
    page: pageFromUrl(attempt.targetUrl),
    testCaseId: attempt.testCaseId,
    attemptId: attempt.attemptId,
    module: attempt.module || NOT_AVAILABLE,
    severity: attempt.severity,
    confidence: attempt.assertionRan && attempt.evidencePresent ? 'recorded' : 'not_recorded',
    failureCategory: attempt.failureCategory ?? attempt.canonicalStatus,
    status: attempt.canonicalStatus,
    expected: expectedMatch?.[1]?.trim() || NOT_AVAILABLE,
    actual: actualMatch?.[1]?.trim() || NOT_AVAILABLE,
    reproductionSteps: attempt.sourceTitle?.trim()
      ? `Recorded title: ${attempt.sourceTitle.trim()}`
      : NOT_AVAILABLE,
    timestamp: attempt.endedAt || attempt.startedAt || NOT_AVAILABLE,
    evidence,
    defectId: null,
    retestAttemptIds: attempt.isRetest ? [attempt.attemptId] : retestAttemptIds.filter((id) => id === attempt.attemptId),
    browser: attempt.browser,
    viewport: attempt.viewport,
    assertionFailureCount: countAssertions(attempt.errorMessage, attempt.canonicalStatus),
  };
}

export function buildFindingsCatalog(
  store: CanonicalResultStore | null,
  options: { fileExists?: (filePath: string) => boolean } = {}
): FindingsCatalog {
  const fileExists = options.fileExists ?? ((filePath: string) => fs.existsSync(filePath));
  if (!store) {
    return {
      schema: FINDINGS_SCHEMA,
      projectId: NOT_AVAILABLE,
      runId: NOT_AVAILABLE,
      source: 'not_present',
      reason: 'Canonical results were not present. Findings were not invented.',
      findings: [],
      summary: { findingCount: 0, uniqueFailedTestCases: 0, assertionFailureCount: 0, byStatus: {} },
    };
  }
  const retests = new Map(store.outcomes.map((row) => [row.testCaseId, row.retestAttemptIds]));
  const findings = store.attempts
    .filter((attempt) => attempt.canonicalStatus !== 'PASSED')
    .map((attempt) => findingFromAttempt(attempt, retests.get(attempt.testCaseId) ?? [], fileExists));
  const byStatus: Record<string, number> = {};
  for (const finding of findings) {
    byStatus[finding.status] = (byStatus[finding.status] ?? 0) + 1;
  }
  return {
    schema: FINDINGS_SCHEMA,
    projectId: store.projectId,
    runId: store.runId,
    source: 'canonical-results/v1',
    reason: 'Findings are non-passing canonical attempts. PASSED attempts are not findings.',
    findings,
    summary: {
      findingCount: findings.length,
      uniqueFailedTestCases: new Set(
        findings.filter((row) => row.status === 'FAILED_PRODUCT').map((row) => row.testCaseId)
      ).size,
      assertionFailureCount: findings.reduce((sum, row) => sum + row.assertionFailureCount, 0),
      byStatus,
    },
  };
}

export function catalogAgreesWithMetrics(catalog: FindingsCatalog, metrics: RunMetrics | null): string[] {
  if (!metrics) return [];
  const failures: string[] = [];
  const productFindings = catalog.summary.uniqueFailedTestCases;
  if (productFindings !== metrics.categories.FAILED_PRODUCT) {
    failures.push(
      `Unique failed test cases ${productFindings} do not match metrics FAILED_PRODUCT ${metrics.categories.FAILED_PRODUCT}.`
    );
  }
  return failures;
}
