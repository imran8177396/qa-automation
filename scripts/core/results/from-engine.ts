import type { TestResult } from '../engine-contract';
import { DEFAULT_PROJECT_ID } from '../platform/project';
import type { CanonicalAttempt, CanonicalEvidenceRef, CanonicalSeverity } from './types';
import { buildCanonicalAttempt, canonicalTestCaseId } from './identity';

function metaString(metadata: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = metadata?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function metaNumber(metadata: Record<string, unknown> | undefined, key: string): number | undefined {
  const value = metadata?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function engineEvidence(result: TestResult): CanonicalEvidenceRef[] {
  const refs: CanonicalEvidenceRef[] = [];
  const shot = result.evidence?.screenshot;
  if (typeof shot === 'string' && shot.trim()) {
    refs.push({ kind: 'screenshot', path: shot, available: true });
  }
  const log = result.evidence?.log;
  if (typeof log === 'string' && log.trim()) {
    refs.push({ kind: 'log', path: log, available: true });
  }
  for (const artifact of result.evidence?.artifacts ?? []) {
    if (!artifact?.relativePath) continue;
    refs.push({
      kind: artifact.kind ?? 'artifact',
      path: String(artifact.relativePath),
      available: artifact.written === true || artifact.source === 'existing',
    });
  }
  return refs;
}

function engineSeverity(value: string | undefined): CanonicalSeverity {
  if (value === 'critical' || value === 'high' || value === 'medium' || value === 'low' || value === 'info') {
    return value;
  }
  return 'unclassified';
}

export function canonicalAttemptsFromEngineResults(
  results: TestResult[],
  defaults: { projectId?: string; environmentId?: string; runId?: string; targetUrl?: string } = {}
): CanonicalAttempt[] {
  return results.map((result, index) => {
    const metadata = result.metadata;
    const sourceId = typeof result.id === 'string' && result.id.trim() ? result.id.trim() : `engine-${index}`;
    const attemptNumber = metaNumber(metadata, 'attemptNumber') ?? metaNumber(metadata, 'retry') ?? 0;
    const hasAssertionPair = result.assertion?.expected !== undefined && result.assertion?.actual !== undefined;
    return buildCanonicalAttempt(
      {
        projectId: metaString(metadata, 'projectId') ?? defaults.projectId,
        environmentId: metaString(metadata, 'environment') ?? defaults.environmentId,
        runId: metaString(metadata, 'runId') ?? metaString(metadata, 'executionId') ?? defaults.runId,
        testCaseId: canonicalTestCaseId({
          module: String(result.testType || 'engine'),
          name: result.name,
          sourceId,
        }),
        attemptNumber,
        module: String(result.testType || 'engine'),
        testCategory: String(result.category || 'unspecified'),
        sourceTitle: result.name,
        targetUrl: result.target ?? defaults.targetUrl,
        browser: metaString(metadata, 'browser') ?? null,
        viewport: metaString(metadata, 'viewport') ?? null,
        durationMs: result.durationMs,
        sourceStatus: result.status,
        severity: engineSeverity(result.severity),
        errorMessage: result.error?.message ?? (typeof metadata?.reason === 'string' ? metadata.reason : null),
        stackTrace: result.error?.stack ?? null,
        evidence: engineEvidence(result),
        assertionRan: hasAssertionPair || result.status === 'PASS',
        ownerClassification: metaString(metadata, 'ownerClassification'),
        failureClass: metaString(metadata, 'classification'),
        isRetest: metaString(metadata, 'retest') === 'true' || metadata?.isRetest === true,
      },
      { projectId: defaults.projectId ?? DEFAULT_PROJECT_ID, ...defaults }
    );
  });
}
