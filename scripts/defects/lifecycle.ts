/**
 * Defect and retest lifecycle. Original FAIL evidence stays on the source
 * record. These outcomes are a separate history.
 */

export const DEFECT_LIFECYCLE_SCHEMA = 'defect-lifecycle/v1' as const;

export const RETEST_LIFECYCLE_OUTCOMES = [
  'CONFIRMED_FIXED',
  'STILL_FAILING',
  'INTERMITTENT',
  'UNABLE_TO_RETEST',
  'NEEDS_REVIEW',
] as const;

export type RetestLifecycleOutcome = (typeof RETEST_LIFECYCLE_OUTCOMES)[number];

export interface FlakyPolicy {
  /** How many of the latest executions are inspected. */
  windowSize: number;
  /** Flaky requires at least this many observations. One failure is never flaky. */
  minimumObservations: number;
}

export const DEFAULT_FLAKY_POLICY: FlakyPolicy = { windowSize: 5, minimumObservations: 3 };

/** A configured minimum below 2 is raised to 2 so one failure cannot be labeled flaky. */
export function flakyPolicyFromConfig(config?: { windowSize?: number; minimumObservations?: number } | null): FlakyPolicy {
  const windowSize = config?.windowSize && config.windowSize > 0 ? config.windowSize : DEFAULT_FLAKY_POLICY.windowSize;
  const requested = config?.minimumObservations ?? DEFAULT_FLAKY_POLICY.minimumObservations;
  return { windowSize, minimumObservations: Math.max(2, requested) };
}

export interface ExecutionObservation {
  runId: string;
  status: 'PASS' | 'FAIL';
  timestamp: string;
  durationMs: number | null;
}

export interface DefectEvidenceRef {
  kind: string;
  path: string | null;
  availability: 'captured' | 'not_captured' | 'incomplete';
}

export interface DefectLifecycleRecord {
  schema: typeof DEFECT_LIFECYCLE_SCHEMA;
  defectId: string;
  originalTestCaseId: string;
  originalAttemptId: string;
  originalFindingId: string;
  originalStatus: 'FAIL';
  originalEvidence: DefectEvidenceRef[];
  fixedBuild: string | null;
  retestRunId: string | null;
  retestEnvironment: string | null;
  retestOutcome: RetestLifecycleOutcome;
  regressionTests: Array<{ id: string; result: 'PASS' | 'FAIL' | 'NOT_EXECUTED' }>;
  rootCauseCategory: string;
  rootCause: { statement: string; kind: 'confirmed' | 'hypothesis' };
  owner: string | null;
  defectStatus: 'OPEN' | 'RETESTED' | 'FIXED' | 'NEEDS_REVIEW';
  history: Array<{ runId: string; outcome: RetestLifecycleOutcome; timestamp: string }>;
  recurrenceCount: number;
  duplicateSuggestions: Array<{ findingId: string; reason: string }>;
  requirementIds: string[];
  flaky: boolean;
  flakyReason: string;
}

export interface RecommendedAction {
  findingId: string;
  problem: string;
  evidence: string;
  investigation: string;
  acceptanceCriteria: string;
  retestRequirement: string;
}

export interface LifecycleInput {
  defectId: string;
  testCaseId: string;
  attemptId: string;
  findingId: string;
  evidence: DefectEvidenceRef[];
  fixedBuild?: string | null;
  retestRunId?: string | null;
  retestEnvironment?: string | null;
  retestResult?: 'PASS' | 'FAIL' | 'NOT_EXECUTED' | null;
  regressionTests?: Array<{ id: string; result: 'PASS' | 'FAIL' | 'NOT_EXECUTED' }>;
  observations?: ExecutionObservation[];
  owner?: string | null;
  rootCauseCategory?: string | null;
  /** Set only when evidence confirms the cause. Otherwise the statement stays a hypothesis. */
  rootCauseConfirmed?: boolean;
  probableCause?: string | null;
  requirementIds?: string[];
  relatedFindings?: Array<{ findingId: string; signature: string }>;
  signature?: string;
  timestamp?: string;
  policy?: FlakyPolicy;
}

export function detectFlaky(
  observations: ExecutionObservation[],
  policy: FlakyPolicy = DEFAULT_FLAKY_POLICY
): { flaky: boolean; reason: string } {
  const window = observations.slice(-Math.max(1, policy.windowSize));
  if (window.length < policy.minimumObservations) {
    return {
      flaky: false,
      reason: `${window.length} observation(s) in the window; flaky requires at least ${policy.minimumObservations}. One failure is not flaky.`,
    };
  }
  const statuses = new Set(window.map((row) => row.status));
  if (statuses.has('PASS') && statuses.has('FAIL')) {
    return {
      flaky: true,
      reason: `Pass and fail both occur in the last ${window.length} observations (window ${policy.windowSize}, minimum ${policy.minimumObservations}).`,
    };
  }
  return {
    flaky: false,
    reason: `The last ${window.length} observations are consistent (${[...statuses].join(', ')}).`,
  };
}

export function retestOutcomeFor(input: {
  retestResult?: 'PASS' | 'FAIL' | 'NOT_EXECUTED' | null;
  flaky: boolean;
}): RetestLifecycleOutcome {
  if (input.retestResult == null) return 'NEEDS_REVIEW';
  if (input.retestResult === 'NOT_EXECUTED') return 'UNABLE_TO_RETEST';
  if (input.flaky) return 'INTERMITTENT';
  if (input.retestResult === 'FAIL') return 'STILL_FAILING';
  return 'CONFIRMED_FIXED';
}

export function failureRateTrend(runs: Array<{ executed: number; failed: number }>): {
  points: number;
  rates: Array<number | null>;
  direction: 'up' | 'down' | 'flat' | 'not_enough_data';
} {
  const rates = runs.map((row) => (row.executed > 0 ? Math.round((row.failed / row.executed) * 1000) / 10 : null));
  const measured = rates.filter((value): value is number => value != null);
  if (measured.length < 2) return { points: measured.length, rates, direction: 'not_enough_data' };
  const delta = measured[measured.length - 1]! - measured[0]!;
  return { points: measured.length, rates, direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat' };
}

export function durationTrend(runs: Array<{ durationMs: number | null }>): {
  points: number;
  direction: 'up' | 'down' | 'flat' | 'not_enough_data';
} {
  const measured = runs.map((row) => row.durationMs).filter((value): value is number => value != null);
  if (measured.length < 2) return { points: measured.length, direction: 'not_enough_data' };
  const delta = measured[measured.length - 1]! - measured[0]!;
  return { points: measured.length, direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat' };
}

export function suggestDuplicates(
  findingId: string,
  signature: string,
  related: Array<{ findingId: string; signature: string }>
): Array<{ findingId: string; reason: string }> {
  const key = signature.trim().toLowerCase();
  if (!key) return [];
  return related
    .filter((row) => row.findingId !== findingId && row.signature.trim().toLowerCase() === key)
    .map((row) => ({ findingId: row.findingId, reason: `Same recorded signature as ${findingId}. Suggestion only; records were not merged.` }));
}

export function buildDefectRecord(input: LifecycleInput): DefectLifecycleRecord {
  const policy = input.policy ?? DEFAULT_FLAKY_POLICY;
  const observations = input.observations ?? [];
  const flaky = detectFlaky(observations, policy);
  const retestOutcome = retestOutcomeFor({ retestResult: input.retestResult, flaky: flaky.flaky });
  const recurrenceCount = observations.filter((row) => row.status === 'FAIL').length;
  const confirmed = input.rootCauseConfirmed === true && Boolean(input.probableCause?.trim());
  const historyOutcome = retestOutcome;
  return {
    schema: DEFECT_LIFECYCLE_SCHEMA,
    defectId: input.defectId,
    originalTestCaseId: input.testCaseId,
    originalAttemptId: input.attemptId,
    originalFindingId: input.findingId,
    originalStatus: 'FAIL',
    originalEvidence: input.evidence,
    fixedBuild: input.fixedBuild?.trim() ? input.fixedBuild.trim() : null,
    retestRunId: input.retestRunId ?? null,
    retestEnvironment: input.retestEnvironment ?? null,
    retestOutcome,
    regressionTests: input.regressionTests ?? [],
    rootCauseCategory: input.rootCauseCategory?.trim() || 'UNCLASSIFIED',
    rootCause: {
      statement: input.probableCause?.trim() || 'No cause was recorded.',
      kind: confirmed ? 'confirmed' : 'hypothesis',
    },
    owner: input.owner ?? null,
    defectStatus:
      retestOutcome === 'CONFIRMED_FIXED'
        ? 'FIXED'
        : retestOutcome === 'NEEDS_REVIEW' || retestOutcome === 'UNABLE_TO_RETEST'
          ? 'NEEDS_REVIEW'
          : input.retestResult
            ? 'RETESTED'
            : 'OPEN',
    history: input.retestRunId
      ? [{ runId: input.retestRunId, outcome: historyOutcome, timestamp: input.timestamp ?? 'NOT_AVAILABLE' }]
      : [],
    recurrenceCount,
    duplicateSuggestions: suggestDuplicates(input.findingId, input.signature ?? '', input.relatedFindings ?? []),
    requirementIds: input.requirementIds ?? [],
    flaky: flaky.flaky,
    flakyReason: flaky.reason,
  };
}

export function recommendedActionFor(record: DefectLifecycleRecord): RecommendedAction {
  const captured = record.originalEvidence.filter((row) => row.availability === 'captured' && row.path);
  const evidence = captured.length
    ? captured.map((row) => `${row.kind} ${row.path}`).join('; ')
    : 'No captured evidence path was recorded.';
  return {
    findingId: record.originalFindingId,
    problem: `${record.originalTestCaseId} original status remains FAIL. Retest outcome is ${record.retestOutcome}.`,
    evidence,
    investigation: `Inspect ${record.originalFindingId} and attempt ${record.originalAttemptId}. Root cause is a ${record.rootCause.kind}: ${record.rootCause.statement}`,
    acceptanceCriteria: 'The original assertion passes on the retest build without weakening the assertion, and the original FAIL record is still present.',
    retestRequirement: record.retestRunId
      ? `Record the next retest against run ${record.retestRunId} in environment ${record.retestEnvironment ?? 'NOT_AVAILABLE'} without replacing the original evidence.`
      : 'Run a separate retest and record its run id. Do not overwrite the original attempt.',
  };
}

export function regressionImpact(records: DefectLifecycleRecord[]): {
  selected: number;
  failed: number;
  notExecuted: number;
} {
  const tests = records.flatMap((row) => row.regressionTests);
  return {
    selected: tests.length,
    failed: tests.filter((row) => row.result === 'FAIL').length,
    notExecuted: tests.filter((row) => row.result === 'NOT_EXECUTED').length,
  };
}
