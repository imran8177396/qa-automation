import { createHash } from 'node:crypto';
import { DEFAULT_PROJECT_ID } from '../platform/project';
import { createExecutionId } from '../platform/observability';
import type { AttemptDraft, CanonicalAttempt, CanonicalEvidenceRef } from './types';
import { CANONICAL_RESULT_SCHEMA } from './types';
import { mapHistoricalStatus } from './mapping';

const UNIT_SEP = '\u0001';

export function stableId(parts: Array<string | null | undefined>): string {
  const key = parts.map((part) => String(part ?? '').trim()).join(UNIT_SEP);
  return createHash('sha256').update(key).digest('hex').slice(0, 16);
}

export function canonicalTestCaseId(input: {
  module: string;
  name?: string;
  sourceId?: string;
  browser?: string | null;
}): string {
  if (input.sourceId && /^TC-[0-9a-f]{12}$/i.test(input.sourceId.trim())) {
    return input.sourceId.trim();
  }
  return `TC-${stableId([input.module, input.sourceId, input.name, input.browser])}`;
}

export function canonicalAttemptId(runId: string, testCaseId: string, attemptNumber: number): string {
  return `${runId}::${testCaseId}::a${attemptNumber}`;
}

export function evidencePresent(refs: CanonicalEvidenceRef[] | undefined, errorMessage?: string | null): boolean {
  if (errorMessage && errorMessage.trim()) return true;
  return Boolean(refs?.some((row) => row.available && row.path.trim()));
}

const ASSERTION_ERROR = /expected[:\s]|received[:\s]|to(be|equal|have|contain)|expect\(/i;
const INFRA_ERROR =
  /browser has been closed|target closed|browserContext\.newPage|page crashed|protocol error|executable doesn't exist/i;

export function assertionRanFromError(input: {
  sourceStatus: string;
  errorMessage?: string | null;
  hasAssertionPair?: boolean;
}): boolean {
  const status = input.sourceStatus.trim().toUpperCase();
  if (status === 'PASS' || status === 'PASSED') return true;
  if (input.hasAssertionPair) return true;
  const message = input.errorMessage ?? '';
  if (!message.trim()) return false;
  if (INFRA_ERROR.test(message)) return false;
  return ASSERTION_ERROR.test(message);
}

export function buildCanonicalAttempt(
  draft: AttemptDraft,
  defaults: { projectId?: string; environmentId?: string; runId?: string; targetUrl?: string } = {}
): CanonicalAttempt {
  const projectId = (draft.projectId ?? defaults.projectId ?? DEFAULT_PROJECT_ID).trim() || DEFAULT_PROJECT_ID;
  const environmentId = (draft.environmentId ?? defaults.environmentId ?? 'development').trim() || 'development';
  const runId = (draft.runId ?? defaults.runId ?? createExecutionId()).trim();
  const attemptNumber = Number.isInteger(draft.attemptNumber) && (draft.attemptNumber ?? 0) >= 0 ? (draft.attemptNumber as number) : 0;
  const evidence = draft.evidence ?? [];
  const errorMessage = draft.errorMessage?.trim() ? draft.errorMessage.trim() : null;
  const hasEvidence = evidencePresent(evidence, errorMessage);
  const assertionRan =
    draft.assertionRan ??
    assertionRanFromError({
      sourceStatus: draft.sourceStatus,
      errorMessage,
      hasAssertionPair: false,
    });
  const mapped = mapHistoricalStatus({
    sourceStatus: draft.sourceStatus,
    assertionRan,
    evidencePresent: hasEvidence,
    ownerClassification: draft.ownerClassification,
    failureClass: draft.failureClass,
  });
  const testCaseId = draft.testCaseId.trim();
  return {
    schema: CANONICAL_RESULT_SCHEMA,
    projectId,
    environmentId,
    runId,
    testCaseId,
    attemptId: canonicalAttemptId(runId, testCaseId, attemptNumber),
    attemptNumber,
    module: draft.module,
    testCategory: draft.testCategory,
    sourceTitle: draft.sourceTitle ?? null,
    targetUrl: (draft.targetUrl ?? defaults.targetUrl ?? '').trim(),
    browser: draft.browser ?? null,
    viewport: draft.viewport ?? null,
    startedAt: draft.startedAt ?? null,
    endedAt: draft.endedAt ?? null,
    durationMs: typeof draft.durationMs === 'number' && Number.isFinite(draft.durationMs) ? draft.durationMs : null,
    sourceStatus: draft.sourceStatus,
    canonicalStatus: mapped.canonicalStatus,
    mappingReason: mapped.mappingReason,
    failureCategory: draft.failureCategory ?? mapped.failureCategory,
    severity: draft.severity ?? 'unclassified',
    errorMessage,
    stackTrace: draft.stackTrace?.trim() ? draft.stackTrace.trim() : null,
    evidence,
    assertionRan,
    evidencePresent: hasEvidence,
    isRetest: draft.isRetest === true,
    isRetry: attemptNumber > 0,
  };
}
