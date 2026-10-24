import {
  CANONICAL_OUTCOME_STATUSES,
  type CanonicalFailureCategory,
  type CanonicalOutcomeStatus,
  type MappingContext,
} from './types';

/**
 * Default historical → canonical map.
 * FAIL is never FAILED_PRODUCT here. Product failure requires classification
 * (assertion ran + evidence + APPLICATION owner).
 */
export const HISTORICAL_STATUS_MAP: Readonly<Record<string, CanonicalOutcomeStatus>> = {
  PASS: 'PASSED',
  PASSED: 'PASSED',
  FAIL: 'NEEDS_REVIEW',
  FAILED: 'NEEDS_REVIEW',
  UNEXPECTED: 'NEEDS_REVIEW',
  SKIPPED: 'SKIPPED',
  BLOCKED: 'BLOCKED',
  NOT_TESTED: 'NOT_EXECUTED',
  NOT_EXECUTED: 'NOT_EXECUTED',
  REQUIRES_CONFIGURATION: 'BLOCKED',
  NOT_APPLICABLE: 'NOT_APPLICABLE',
  TIMEOUT: 'ERROR_ENVIRONMENT',
  TIMEDOUT: 'ERROR_ENVIRONMENT',
  CANCELLED: 'NOT_EXECUTED',
  INTERRUPTED: 'NOT_EXECUTED',
  FLAKY: 'NEEDS_REVIEW',
  UNKNOWN: 'NEEDS_REVIEW',
  RECORDED: 'NEEDS_REVIEW',
};

const PRODUCT_OWNERS = new Set(['APPLICATION']);
const AUTOMATION_OWNERS = new Set(['AUTOMATION', 'TEST_DATA']);
const ENVIRONMENT_OWNERS = new Set(['ENVIRONMENT', 'NETWORK', 'BROWSER', 'DEPENDENCY']);
const BLOCKING_OWNERS = new Set(['CONFIGURATION']);
const ASSERTION_FAILURE_CLASSES = new Set(['ASSERTION_FAILURE']);
const ENVIRONMENT_FAILURE_CLASSES = new Set([
  'NAVIGATION_TIMEOUT',
  'ELEMENT_TIMEOUT',
  'NETWORK_ERROR',
  'ENVIRONMENT',
]);

export function normalizeSourceStatus(status: string): string {
  return String(status ?? '').trim().toUpperCase();
}

export function isCanonicalOutcomeStatus(value: string): value is CanonicalOutcomeStatus {
  return (CANONICAL_OUTCOME_STATUSES as readonly string[]).includes(value);
}

export function failureCategoryFromOwner(
  owner: string | null | undefined
): CanonicalFailureCategory | null {
  if (!owner) return null;
  const upper = owner.trim().toUpperCase();
  if (PRODUCT_OWNERS.has(upper)) return 'PRODUCT';
  if (AUTOMATION_OWNERS.has(upper)) return 'AUTOMATION';
  if (ENVIRONMENT_OWNERS.has(upper)) return 'ENVIRONMENT';
  if (BLOCKING_OWNERS.has(upper)) return 'CONFIGURATION';
  if (upper === 'UNKNOWN') return 'UNCLASSIFIED';
  return 'UNCLASSIFIED';
}

/**
 * Explicit mapping. Does not mutate the source status.
 * A product failure is never inferred from infrastructure, missing evidence,
 * or an assertion that never ran.
 */
export function mapHistoricalStatus(context: MappingContext): {
  canonicalStatus: CanonicalOutcomeStatus;
  mappingReason: string;
  failureCategory: CanonicalFailureCategory | null;
} {
  const source = normalizeSourceStatus(context.sourceStatus);
  const defaultStatus = HISTORICAL_STATUS_MAP[source];
  const owner = failureCategoryFromOwner(context.ownerClassification);
  const failureClass = context.failureClass?.trim().toUpperCase() ?? '';

  if (!defaultStatus) {
    return {
      canonicalStatus: 'NEEDS_REVIEW',
      mappingReason: `Unmapped historical status ${JSON.stringify(source)} was not reinterpreted as PASSED or FAILED_PRODUCT.`,
      failureCategory: owner ?? 'UNCLASSIFIED',
    };
  }

  const isFailLike = source === 'FAIL' || source === 'FAILED' || source === 'UNEXPECTED';
  if (!isFailLike) {
    return {
      canonicalStatus: defaultStatus,
      mappingReason: `Historical ${source} maps to ${defaultStatus} via HISTORICAL_STATUS_MAP.`,
      failureCategory: owner,
    };
  }

  if (failureClass === 'NETWORK_ERROR') {
    return {
      canonicalStatus: 'ERROR_ENVIRONMENT',
      mappingReason: 'Historical FAIL mapped to ERROR_ENVIRONMENT from mechanism NETWORK_ERROR (network/DNS). Not a product failure.',
      failureCategory: 'ENVIRONMENT',
    };
  }

  if (!context.assertionRan) {
    return {
      canonicalStatus: 'NEEDS_REVIEW',
      mappingReason: 'Historical FAIL was not mapped to FAILED_PRODUCT because an assertion never ran.',
      failureCategory: owner ?? 'UNCLASSIFIED',
    };
  }

  if (!context.evidencePresent) {
    return {
      canonicalStatus: 'NEEDS_REVIEW',
      mappingReason: 'Historical FAIL was not mapped to FAILED_PRODUCT because evidence was missing.',
      failureCategory: owner ?? 'UNCLASSIFIED',
    };
  }

  if (owner === 'AUTOMATION') {
    return {
      canonicalStatus: 'ERROR_AUTOMATION',
      mappingReason: 'Historical FAIL mapped to ERROR_AUTOMATION from owner AUTOMATION/TEST_DATA.',
      failureCategory: 'AUTOMATION',
    };
  }

  if (owner === 'ENVIRONMENT') {
    return {
      canonicalStatus: 'ERROR_ENVIRONMENT',
      mappingReason: 'Historical FAIL mapped to ERROR_ENVIRONMENT from owner ENVIRONMENT/NETWORK/BROWSER/DEPENDENCY.',
      failureCategory: 'ENVIRONMENT',
    };
  }

  if (owner === 'CONFIGURATION') {
    return {
      canonicalStatus: 'BLOCKED',
      mappingReason: 'Historical FAIL mapped to BLOCKED from owner CONFIGURATION.',
      failureCategory: 'CONFIGURATION',
    };
  }

  if (owner === 'PRODUCT') {
    return {
      canonicalStatus: 'FAILED_PRODUCT',
      mappingReason: 'Historical FAIL mapped to FAILED_PRODUCT: assertion ran, evidence present, owner APPLICATION.',
      failureCategory: 'PRODUCT',
    };
  }

  if (ASSERTION_FAILURE_CLASSES.has(failureClass) && (owner === null || owner === 'UNCLASSIFIED')) {
    return {
      canonicalStatus: 'FAILED_PRODUCT',
      mappingReason: 'Historical FAIL mapped to FAILED_PRODUCT: assertion ran, evidence present, mechanism ASSERTION_FAILURE.',
      failureCategory: 'PRODUCT',
    };
  }

  if (ENVIRONMENT_FAILURE_CLASSES.has(failureClass) && (owner === null || owner === 'UNCLASSIFIED')) {
    return {
      canonicalStatus: 'ERROR_ENVIRONMENT',
      mappingReason: `Historical FAIL mapped to ERROR_ENVIRONMENT from mechanism ${failureClass}.`,
      failureCategory: 'ENVIRONMENT',
    };
  }

  return {
    canonicalStatus: 'NEEDS_REVIEW',
    mappingReason:
      'Historical FAIL stays NEEDS_REVIEW: product failure is not inferred without APPLICATION owner or assertion evidence.',
    failureCategory: owner ?? 'UNCLASSIFIED',
  };
}
