export { CANONICAL_OUTCOME_STATUSES, CANONICAL_RESULT_SCHEMA, HISTORICAL_SOURCE_STATUSES } from './types';
export type {
  AttemptDraft,
  CanonicalAttempt,
  CanonicalOutcomeStatus,
  CanonicalResultStore,
  CanonicalRunSummary,
  CanonicalTestCaseOutcome,
  MappingContext,
} from './types';
export { HISTORICAL_STATUS_MAP, mapHistoricalStatus, normalizeSourceStatus } from './mapping';
export { buildCanonicalAttempt, canonicalAttemptId, canonicalTestCaseId } from './identity';
export { CanonicalConstraintError, insertAttempt } from './constraints';
export { finalizeTestCase, finalizeAllTestCases } from './outcome';
export { summarizeCanonicalOutcomes, countFinalStatuses } from './summary';
export { buildCanonicalStore, writeCanonicalStore, readCanonicalStore, readCanonicalSummary } from './persist';
export { rebuildCanonicalResultsFromDisk } from './collect';
export { canonicalAttemptsFromEngineResults } from './from-engine';
export { applyFailureClassifications } from './from-failures';
