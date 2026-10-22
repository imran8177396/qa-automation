import { labelledPassRate } from '../lib/pass-rate';
import { emptyCanonicalStatusCounts } from '../core/results/summary';
import type { CanonicalAttempt, CanonicalOutcomeStatus, CanonicalStatusCounts, CanonicalTestCaseOutcome } from '../core/results/types';
import type {
  CountedMetric,
  MetricsRequirement,
  MetricsTestCase,
  ReleaseDecision,
  ReleasePolicy,
  RunMetrics,
} from './types';
import { METRICS_SCHEMA } from './types';

const PRODUCT_OUTCOMES = new Set<CanonicalOutcomeStatus>(['PASSED', 'FAILED_PRODUCT']);

const PRODUCT_PASS_EXCLUSIONS = [
  'BLOCKED',
  'SKIPPED',
  'NOT_APPLICABLE',
  'NOT_EXECUTED',
  'NEEDS_REVIEW',
  'ERROR_AUTOMATION',
  'ERROR_ENVIRONMENT',
  'retries',
  'generated-unexecuted',
  'cases without a product assertion or evidence',
];

const COVERAGE_EXCLUSIONS = [
  'NOT_APPLICABLE',
  'generated-unexecuted cases outside the applicable scope',
  'retries are not extra cases',
];

const REQUIREMENT_EXCLUSIONS = ['out-of-scope requirements', 'requirements with no evidence reference'];

const ENVIRONMENT_EXCLUSIONS = ['NOT_APPLICABLE', 'FAILED_PRODUCT is not an environment failure', 'generated-unexecuted outside scope'];

const FLAKY_EXCLUSIONS = ['cases with fewer than two attempts in the evaluation window'];

export interface MetricsInput {
  cases: MetricsTestCase[];
  /** Applicable testable case ids. When omitted, in-scope cases are derived from results. */
  applicableTestCaseIds?: string[] | null;
  requirements?: MetricsRequirement[] | null;
  /** When set, must equal the sum of attempt statuses. */
  attemptTotal?: number | null;
  releasePolicy?: ReleasePolicy | null;
  modulesPresent?: string[];
  unresolvedCriticalDefects?: number | null;
}

interface AdjustedCase {
  testCaseId: string;
  status: CanonicalOutcomeStatus;
  attemptStatuses: CanonicalOutcomeStatus[];
  inCoverageScope: boolean;
  generatedUnexecuted: boolean;
}

function metric(id: string, numerator: number, denominator: number, exclusions: string[]): CountedMetric {
  const rate = labelledPassRate({
    scope: id,
    numerator,
    denominator,
    excludesSkipped: true,
  });
  const exclusionText = exclusions.join(', ');
  const display =
    rate.value == null
      ? `NOT_MEASURED (${numerator}/${denominator}; excludes ${exclusionText})`
      : `${rate.value}% (${numerator}/${denominator}; excludes ${exclusionText})`;
  return {
    id,
    numerator,
    denominator,
    percent: rate.value,
    exclusions,
    display,
  };
}

function productStatus(row: MetricsTestCase): CanonicalOutcomeStatus {
  if (!PRODUCT_OUTCOMES.has(row.finalStatus)) return row.finalStatus;
  if (row.assertionRan && row.evidencePresent) return row.finalStatus;
  return 'NEEDS_REVIEW';
}

/**
 * Duplicate ids collapse to one case. Conflicting adjusted statuses become
 * NEEDS_REVIEW. Attempt lists are concatenated, so retries do not add cases.
 */
export function dedupeCases(cases: MetricsTestCase[]): AdjustedCase[] {
  const grouped = new Map<string, MetricsTestCase[]>();
  for (const row of cases) {
    const list = grouped.get(row.testCaseId) ?? [];
    list.push(row);
    grouped.set(row.testCaseId, list);
  }
  const adjusted: AdjustedCase[] = [];
  for (const [testCaseId, rows] of grouped) {
    const statuses = rows.map(productStatus);
    const status = new Set(statuses).size === 1 ? statuses[0]! : 'NEEDS_REVIEW';
    const generatedUnexecuted = rows.every((row) => row.generatedUnexecuted === true && row.finalStatus === 'NOT_EXECUTED');
    adjusted.push({
      testCaseId,
      status,
      attemptStatuses: rows.flatMap((row) => row.attemptStatuses),
      inCoverageScope: !generatedUnexecuted,
      generatedUnexecuted,
    });
  }
  return adjusted;
}

function applyScope(cases: AdjustedCase[], applicable: string[] | null | undefined): AdjustedCase[] {
  if (!applicable) return cases;
  const byId = new Map(cases.map((row) => [row.testCaseId, row]));
  return applicable.map((testCaseId) => {
    const existing = byId.get(testCaseId);
    if (!existing) {
      return {
        testCaseId,
        status: 'NOT_EXECUTED' as const,
        attemptStatuses: [],
        inCoverageScope: true,
        generatedUnexecuted: false,
      };
    }
    return { ...existing, inCoverageScope: true, generatedUnexecuted: false };
  });
}

function countCategories(cases: AdjustedCase[]): CanonicalStatusCounts {
  const counts = emptyCanonicalStatusCounts();
  for (const row of cases) {
    if (!row.inCoverageScope && row.generatedUnexecuted) continue;
    counts[row.status] += 1;
  }
  return counts;
}

function isInconsistent(statuses: CanonicalOutcomeStatus[]): boolean {
  return new Set(statuses).size > 1;
}

export function assertMetricsInvariants(metrics: RunMetrics, attemptTotal: number | null | undefined): void {
  if (!metrics.invariants.ok) {
    throw new Error(`Metrics invariants failed: ${metrics.invariants.failures.join('; ')}`);
  }
  if (attemptTotal != null && metrics.attemptCount !== attemptTotal) {
    throw new Error(`Attempt count ${metrics.attemptCount} does not match execution history ${attemptTotal}.`);
  }
}

export function casesFromCanonical(
  attempts: CanonicalAttempt[],
  outcomes: CanonicalTestCaseOutcome[]
): MetricsTestCase[] {
  const byCase = new Map<string, CanonicalAttempt[]>();
  for (const attempt of attempts) {
    const list = byCase.get(attempt.testCaseId) ?? [];
    list.push(attempt);
    byCase.set(attempt.testCaseId, list);
  }
  return outcomes.map((outcome) => {
    const history = [...(byCase.get(outcome.testCaseId) ?? [])].sort((left, right) => left.attemptNumber - right.attemptNumber);
    const deciding = history[history.length - 1];
    return {
      testCaseId: outcome.testCaseId,
      finalStatus: outcome.finalStatus,
      attemptStatuses: history.length > 0 ? history.map((row) => row.canonicalStatus) : [outcome.finalStatus],
      assertionRan: deciding ? deciding.assertionRan : false,
      evidencePresent: deciding ? deciding.evidencePresent : false,
    };
  });
}

export function decideRelease(
  metrics: Pick<RunMetrics, 'categories' | 'productPassRate' | 'productExecutionCoverage' | 'environmentFailureRate' | 'flakyTestRate'>,
  policy: ReleasePolicy,
  context: { modulesPresent?: string[]; unresolvedCriticalDefects?: number | null } = {}
): ReleaseDecision {
  const reasons: string[] = [];
  let blocked = false;
  let failed = false;
  const modulesPresent = new Set(context.modulesPresent ?? []);
  const hasRule =
    policy.requiredModules.length > 0 ||
    policy.prohibitedStates.length > 0 ||
    policy.minProductPassRatePercent != null ||
    policy.minProductExecutionCoveragePercent != null ||
    policy.maxEnvironmentFailureRatePercent != null ||
    policy.maxFlakyTestRatePercent != null ||
    policy.maxUnresolvedCriticalDefects != null ||
    policy.requireEvidenceForProductOutcomes;

  if (!hasRule) {
    return {
      policyVersion: policy.version,
      status: 'NOT_CONFIGURED',
      reasons: [`Release policy ${policy.version} has no thresholds, required modules, or prohibited states. This is not a product pass.`],
    };
  }

  for (const moduleName of [...policy.requiredModules].sort()) {
    if (!modulesPresent.has(moduleName)) {
      blocked = true;
      reasons.push(`Required module ${moduleName} is missing.`);
    }
  }

  for (const state of [...policy.prohibitedStates].sort()) {
    if (metrics.categories[state] > 0) {
      failed = true;
      reasons.push(`Prohibited state ${state} has ${metrics.categories[state]} test case(s).`);
    }
  }

  const threshold = (
    name: string,
    value: number | null,
    limit: number | null | undefined,
    mode: 'min' | 'max'
  ) => {
    if (limit == null) return;
    if (value == null) {
      blocked = true;
      reasons.push(`${name} was not measured.`);
      return;
    }
    if (mode === 'min' && value < limit) {
      failed = true;
      reasons.push(`${name} ${value}% is below ${limit}%.`);
    }
    if (mode === 'max' && value > limit) {
      failed = true;
      reasons.push(`${name} ${value}% is above ${limit}%.`);
    }
  };

  threshold('Product pass rate', metrics.productPassRate.percent, policy.minProductPassRatePercent, 'min');
  threshold(
    'Product execution coverage',
    metrics.productExecutionCoverage.percent,
    policy.minProductExecutionCoveragePercent,
    'min'
  );
  threshold(
    'Environment failure rate',
    metrics.environmentFailureRate.percent,
    policy.maxEnvironmentFailureRatePercent,
    'max'
  );
  threshold('Flaky-test rate', metrics.flakyTestRate.percent, policy.maxFlakyTestRatePercent, 'max');

  if (policy.maxUnresolvedCriticalDefects != null) {
    if (context.unresolvedCriticalDefects == null) {
      blocked = true;
      reasons.push('Unresolved critical defects were not measured.');
    } else if (context.unresolvedCriticalDefects > policy.maxUnresolvedCriticalDefects) {
      failed = true;
      reasons.push(
        `Unresolved critical defects ${context.unresolvedCriticalDefects} exceed ${policy.maxUnresolvedCriticalDefects}.`
      );
    }
  }

  if (policy.requireEvidenceForProductOutcomes && metrics.categories.NEEDS_REVIEW > 0) {
    failed = true;
    reasons.push('Product outcomes without assertion evidence are NEEDS_REVIEW and block release.');
  }

  reasons.sort();
  const status: ReleaseDecision['status'] = blocked ? 'BLOCKED' : failed ? 'FAIL' : 'PASS';
  if (status === 'PASS') reasons.push(`Release policy ${policy.version} passed.`);
  return { policyVersion: policy.version, status, reasons };
}

/**
 * Official run metrics. Unique cases come from testCaseId. Attempts, retries,
 * and reruns stay in attemptCount. Generated-unexecuted cases outside scope
 * do not enter coverage. A pass or product failure requires assertionRan and
 * evidencePresent.
 */
export function computeRunMetrics(input: MetricsInput): RunMetrics {
  const deduped = dedupeCases(input.cases);
  const scoped = applyScope(deduped, input.applicableTestCaseIds);
  const generatedUnexecuted = input.applicableTestCaseIds
    ? deduped.filter((row) => row.generatedUnexecuted && !input.applicableTestCaseIds?.includes(row.testCaseId)).length
    : deduped.filter((row) => row.generatedUnexecuted && !row.inCoverageScope).length;
  const inScope = scoped.filter((row) => row.inCoverageScope || !row.generatedUnexecuted);
  const categories = countCategories(scoped);
  const uniqueTestCases = inScope.length;
  const attemptCount = inScope.reduce((sum, row) => sum + row.attemptStatuses.length, 0);

  const coverageScope = scoped.filter((row) => row.inCoverageScope && row.status !== 'NOT_APPLICABLE');
  const productNumerator = coverageScope.filter((row) => row.status === 'PASSED' || row.status === 'FAILED_PRODUCT').length;
  const passed = categories.PASSED;
  const failedProduct = categories.FAILED_PRODUCT;
  const environmentDenom = coverageScope.length;
  const flakyEvaluated = inScope.filter((row) => row.attemptStatuses.length >= 2);
  const flakyNumerator = flakyEvaluated.filter((row) => isInconsistent(row.attemptStatuses)).length;

  const requirements = input.requirements ?? null;
  const inScopeRequirements = requirements?.filter((row) => row.inScope) ?? [];
  const requirementsCovered = inScopeRequirements.filter((row) => row.evidenceRefs.some((ref) => ref.trim().length > 0)).length;

  const metricsWithoutDecision: Omit<RunMetrics, 'releaseDecision' | 'invariants'> = {
    schema: METRICS_SCHEMA,
    uniqueTestCases,
    attemptCount,
    generatedUnexecuted,
    categories,
    productPassRate: metric('productPassRate', passed, passed + failedProduct, PRODUCT_PASS_EXCLUSIONS),
    productExecutionCoverage: metric('productExecutionCoverage', productNumerator, coverageScope.length, COVERAGE_EXCLUSIONS),
    requirementCoverage: metric(
      'requirementCoverage',
      requirements == null ? 0 : requirementsCovered,
      requirements == null ? 0 : inScopeRequirements.length,
      REQUIREMENT_EXCLUSIONS
    ),
    environmentFailureRate: metric('environmentFailureRate', categories.ERROR_ENVIRONMENT, environmentDenom, ENVIRONMENT_EXCLUSIONS),
    flakyTestRate: metric('flakyTestRate', flakyNumerator, flakyEvaluated.length, FLAKY_EXCLUSIONS),
  };

  const failures: string[] = [];
  const categorySum = Object.values(categories).reduce((sum, value) => sum + value, 0);
  if (categorySum !== uniqueTestCases) {
    failures.push(`Category sum ${categorySum} does not equal unique test cases ${uniqueTestCases}.`);
  }
  if (input.attemptTotal != null && input.attemptTotal !== attemptCount) {
    failures.push(`Attempt count ${attemptCount} does not equal execution history ${input.attemptTotal}.`);
  }
  if (metricsWithoutDecision.productPassRate.numerator > metricsWithoutDecision.productPassRate.denominator) {
    failures.push('Product pass numerator exceeds its denominator.');
  }

  const invariants = { ok: failures.length === 0, failures };
  const releaseDecision = input.releasePolicy
    ? decideRelease(metricsWithoutDecision, input.releasePolicy, {
        modulesPresent: input.modulesPresent,
        unresolvedCriticalDefects: input.unresolvedCriticalDefects,
      })
    : null;

  return { ...metricsWithoutDecision, invariants, releaseDecision };
}
