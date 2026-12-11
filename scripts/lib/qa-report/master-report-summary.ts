import type { CoverageReport, CoverageSummary, CoverageTotals, DimensionCoverage, RiskArea } from '../../coverage/types';
import type { QualityGateResult } from '../../orchestrator/quality-gate';
import type { CanonicalRunSummary } from '../../core/results/types';
import { canonicalMixedRunsLine } from '../../core/results/persist';
import { NOT_AVAILABLE } from '../suite-origin';
import {
  groupByRootCause,
  memberFromFinding,
  membersFromFailure,
  type RootCauseMember,
} from '../../failures/root-cause';
import { loadRemediationConfig, remediationFor, type RemediationConfig, type RemediationSeverity } from './remediation';
import { formatDurationBetween, formatPktLongDate, PKT_OFFSET, PKT_TIMEZONE } from './timestamps';

export const UNCLASSIFIED_SEVERITY = 'Unclassified';

export type MasterDisplayStatus = 'PASS' | 'FAIL' | 'BLOCKED' | 'NOT TESTED' | 'N/A' | string;

export type MasterSectionKind = 'executive' | 'standard' | 'domain' | 'analysis' | 'appendix';

export interface MasterKpiSnapshot {
  totalTests: number | null;
  executed: number | null;
  passed: number | null;
  failed: number | null;
  blocked: number | null;
  notTested: number | null;
  coveragePercent: number | null;
  passRatePercent: number | null;
  skipped: number | null;
  notApplicable: number | null;
  untestable: number | null;
  passedExecutions: number | null;
  failedExecutions: number | null;
  skippedExecutions: number | null;
  errorAutomation: number | null;
  errorEnvironment: number | null;
  needsReview: number | null;
  scopeItems: number | null;
  scopeCoveragePercent: number | null;
  canonicalAvailable: boolean;
  passRateLabel: string | null;
  productExecutionCoverageLabel: string | null;
  definitions: {
    totalTests: string;
    executed: string;
    passed: string;
    failed: string;
    blocked: string;
    notTested: string;
    coveragePercent: string;
    passRatePercent: string;
  };
  identity: {
    officialTestableFormula: string;
    officialTestableLeft: number | null;
    officialTestableRight: number | null;
    officialTestableHolds: boolean | null;
    fourWaySum: number | null;
    fourWayEqualsTotalTests: boolean | null;
    fourWayNote: string;
  };
}

export interface MasterCoverMeta {
  title: 'MASTER QA REPORT';
  applicationName: string | null;
  applicationUrl: string | null;
  executionDateTime: string | null;
  executionLongDate: string | null;
  reportVersion: string | null;
  frameworkVersion: string | null;
  testRunId: string | null;
  environment: string | null;
  releaseStatus: string | null;
}

export interface MasterReleaseStatus {
  gate: string | null;
  passed: boolean;
  hasBlockers: boolean;
  headline: string;
  blockers: Array<{ code: string; detail: string; area: string }>;
}

export interface MasterKeyFinding {
  index: number;
  area: string;
  finding: string;
  severity: string;
  status: string;
  sourceId: string;
}

export interface MasterDefect {
  id: string;
  area: string;
  description: string;
  severity: string;
  status: string;
  evidence: string;
  group: 'Critical / Release Blocking' | 'High' | 'Medium' | 'Low' | 'Unclassified';
  fromFailures: boolean;
  /** Distinct pages this root cause was observed on. */
  pages: string[];
  browsers: string[];
  /** Raw failure / finding row IDs grouped into this defect. The raw rows stay in the JSON artifacts. */
  rawIds: string[];
  rule: string | null;
  selector: string | null;
}

export interface MasterRecommendedAction {
  severity: RemediationSeverity;
  index: number;
  defectOrTestId: string;
  area: string;
  /** Rule plus selector, or the failing message. */
  whatFailed: string;
  affectedUrls: string[];
  affectedPageCount: number;
  /** One concrete fix line from config/remediation.json. */
  fix: string;
}

export interface MasterDomainMatrixRow {
  area: string;
  sectionId: string;
  tested: string;
  passed: string;
  failed: string;
  blocked: string;
  notTested: string;
  coverage: string;
  sectionStatus: string;
}

export interface MasterFailureDistributionRow {
  category: string;
  /** Defects (root causes) in this category. */
  count: number;
  /** Raw failure rows in this category. */
  rawCount: number;
}

export interface MasterScopeBreakdown {
  included: string[];
  notExecuted: string[];
  blocked: string[];
}

export interface MasterRetestRow {
  test: string;
  original: string;
  retest: string;
  currentStatus: string;
}

export interface ArtifactFinding {
  id?: string;
  testId?: string;
  rule?: string;
  status?: string;
  severity?: string;
  impact?: string;
  page?: string;
  pagePath?: string;
  selector?: string;
  expected?: string;
  actual?: string;
  detail?: string;
  title?: string;
  classification?: string;
  ownerClassification?: string;
  error?: string;
  errorMessage?: string;
}

export interface FailureRecordLike {
  id?: string;
  testId?: string;
  title?: string;
  source?: string;
  classification?: string;
  ownerClassification?: string;
  evidenceExcerpt?: string;
  evidence?: {
    specFile?: string;
    projectName?: string;
    errorMessage?: string;
    screenshotPath?: string;
    videoPath?: string;
    tracePath?: string;
    stackTrace?: string;
    logPath?: string;
    durationMs?: number;
  };
}

export interface FailuresSummaryLike {
  outcome?: string;
  analyzed?: number;
  totalFailures?: number;
  byClass?: Record<string, number>;
  byOwnerClass?: Record<string, number>;
  failures?: FailureRecordLike[];
}

export interface RetestItemLike {
  id?: string;
  originalFailureId?: string;
  title?: string;
  testId?: string;
  originalStatus?: string;
  retestStatus?: string;
  finalStatus?: string;
  ownerClassification?: string;
  stabilityVerdict?: string;
}

export interface RetestSummaryLike {
  status?: string;
  outcome?: string;
  reason?: string;
  selected?: number;
  notSelected?: number;
  executed?: number;
  items?: RetestItemLike[];
}

export interface StageLike {
  key?: string;
  name?: string;
  status?: string;
  reason?: string;
  executedCount?: number;
  exitCode?: number | null;
}

export interface MasterSummarySources {
  coverage: CoverageReport | CoverageSummary | null;
  qualityGate: QualityGateResult | null;
  stages: StageLike[];
  failures: FailuresSummaryLike | null;
  retest: RetestSummaryLike | null;
  moduleFindings: Array<{ area: string; findings: ArtifactFinding[] }>;
  projectName: string;
  baseUrl: string;
  executionId: string;
  startTime: string;
  endTime: string;
  environment: string;
  frameworkVersion: string;
  reportVersion: string;
  browsers: string[];
  testSuite: string;
  overallStatus: string;
  limitations: string[];
  coverageFormula: string;
  canonical?: CanonicalRunSummary | null;
  /** Why canonical data was not used for this run; null when it was used or never existed. */
  canonicalUnavailable?: string | null;
  /** Defaults to config/remediation.json. */
  remediation?: RemediationConfig;
}

export interface MasterNormalizedSummary {
  kpis: MasterKpiSnapshot;
  cover: MasterCoverMeta;
  release: MasterReleaseStatus;
  /** Shown near the top of the summary when failures were owned by NETWORK; null otherwise. */
  networkNotice: string | null;
  /** Shown near the top of the summary when canonical data could not be used, or mixes suites from other runs. */
  canonicalNotice: string | null;
  keyFindings: MasterKeyFinding[];
  defects: MasterDefect[];
  defectsByGroup: Record<MasterDefect['group'], MasterDefect[]>;
  recommendedActions: MasterRecommendedAction[];
  /** Root-cause defects with no rule-based fix in config/remediation.json. */
  unremediatedDefectIds: string[];
  domainMatrix: MasterDomainMatrixRow[];
  scope: MasterScopeBreakdown;
  failureDistribution: MasterFailureDistributionRow[];
  retestRows: MasterRetestRow[];
  limitations: string[];
  methodology: {
    interpretationRules: string[];
    officialFormulas: string[];
    knownLimitations: string[];
    configuration: Array<{ label: string; value: string }>;
  };
}

export const QA_DOMAIN_AREAS = [
  { area: 'Functional UI / E2E', sectionId: 'functional-ui-e2e', stageKeys: ['e2e'], dimensionIds: ['page'] },
  { area: 'Responsive', sectionId: 'responsive-testing', stageKeys: ['responsive'], dimensionIds: ['responsive'] },
  { area: 'Cross-Browser', sectionId: 'cross-browser-testing', stageKeys: ['cross-browser'], dimensionIds: ['browser'] },
  { area: 'Visual', sectionId: 'visual-testing', stageKeys: ['visual'], dimensionIds: ['visual'] },
  { area: 'Accessibility', sectionId: 'accessibility-testing', stageKeys: ['accessibility'], dimensionIds: ['accessibility'] },
  { area: 'API', sectionId: 'api-testing', stageKeys: ['api'], dimensionIds: ['api'] },
  { area: 'UI/API Correlation', sectionId: 'ui-api-correlation', stageKeys: ['workflows'], dimensionIds: ['workflow'] },
  { area: 'Performance', sectionId: 'performance-testing', stageKeys: ['performance'], dimensionIds: [] as string[] },
  { area: 'Security', sectionId: 'security-qa', stageKeys: ['security'], dimensionIds: [] as string[] },
  { area: 'SEO', sectionId: 'seo-qa', stageKeys: ['seo'], dimensionIds: [] as string[] },
  { area: 'Content', sectionId: 'content-qa', stageKeys: ['content'], dimensionIds: [] as string[] },
  { area: 'Console & Network', sectionId: 'console-network', stageKeys: ['console-network'], dimensionIds: [] as string[] },
  { area: 'Workflow', sectionId: 'workflow-testing', stageKeys: ['workflows'], dimensionIds: ['workflow'] },
] as const;

function present(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text || text === NOT_AVAILABLE || text === 'NOT_AVAILABLE') return null;
  return text;
}

export function asDisplay(value: unknown): string {
  return present(value) ?? NOT_AVAILABLE;
}

export function documentedSeverityLabel(row: { severity?: string; impact?: string }): string {
  const raw = String(row.severity ?? '').trim().toLowerCase();
  const impact = String(row.impact ?? '').trim().toLowerCase();
  if (raw === 'critical' || impact === 'critical' || raw === 'p0') return 'Critical';
  if (raw === 'high' || raw === 'p1' || impact === 'serious') return 'High';
  if (raw === 'medium' || raw === 'p2' || impact === 'moderate') return 'Medium';
  if (raw === 'low' || raw === 'p3' || impact === 'minor') return 'Low';
  if (raw === 'info' || raw === 'informational' || impact === 'info') return 'Informational';
  if (raw) return String(row.severity).trim();
  if (impact) return String(row.impact).trim();
  return UNCLASSIFIED_SEVERITY;
}

export function displaySectionStatus(status: string | undefined | null): MasterDisplayStatus {
  const upper = String(status ?? '').trim().toUpperCase();
  if (!upper || upper === NOT_AVAILABLE) return 'NOT TESTED';
  if (
    upper === 'NOT_EXECUTED' ||
    upper === 'NOT_TESTED' ||
    upper === 'UNCOVERED' ||
    upper.includes('NOT TESTED') ||
    upper.includes('UNCOVERED')
  ) {
    return 'NOT TESTED';
  }
  if (upper.includes('BLOCKED')) return 'BLOCKED';
  if (upper.includes('NOT_APPLICABLE') || upper === 'N/A' || upper.includes('NOT APPLICABLE')) return 'N/A';
  if (upper === 'PASS_WITH_FINDINGS') return 'PASS_WITH_FINDINGS';
  if (upper === 'PARTIAL' || upper.includes('FAIL') || upper === 'ERROR' || upper === 'INVALID') return 'FAIL';
  if (upper.includes('PASS') && !upper.includes('FAIL')) return 'PASS';
  return String(status).trim();
}

export function statusTone(status: string): 'pass' | 'fail' | 'blocked' | 'not-tested' | 'info' {
  const display = displaySectionStatus(status);
  const upper = display.toUpperCase();
  if (upper === 'PASS') return 'pass';
  if (upper === 'FAIL' || upper === 'PARTIAL') return 'fail';
  if (upper === 'BLOCKED' || upper === 'PASS_WITH_FINDINGS') return 'blocked';
  if (upper === 'NOT TESTED' || upper === 'N/A' || upper === NOT_AVAILABLE) return 'not-tested';
  return 'info';
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value == null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function coverageTotals(coverage: CoverageReport | CoverageSummary | null): {
  totals: CoverageTotals | null;
  summary: CoverageSummary | null;
} {
  if (!coverage) return { totals: null, summary: null };
  if ('totals' in coverage && coverage.totals) return { totals: coverage.totals, summary: null };
  return { totals: null, summary: coverage as CoverageSummary };
}

export function buildKpiSnapshot(
  coverage: CoverageReport | CoverageSummary | null,
  canonical?: CanonicalRunSummary | null
): MasterKpiSnapshot {
  const { totals, summary } = coverageTotals(coverage);
  const byStatus = totals?.byStatus;
  const totalTests = finiteNumber(totals?.testableItems ?? summary?.testableItems);
  const inventoryTested = finiteNumber(totals?.testedCount ?? summary?.testedCount);
  const inventoryFailed = finiteNumber(totals?.failedCount ?? summary?.failedCount);
  const inventoryBlocked = finiteNumber(totals?.blockedCount ?? summary?.blockedCount);
  const inventoryUncovered = finiteNumber(totals?.uncoveredItems ?? summary?.uncoveredCount);
  const untestable = finiteNumber(byStatus?.UNTESTABLE);
  const officialRight =
    inventoryTested != null && inventoryFailed != null && inventoryUncovered != null
      ? inventoryTested + inventoryFailed + inventoryUncovered
      : null;
  const fourWaySum =
    inventoryTested != null && inventoryFailed != null && inventoryBlocked != null && inventoryUncovered != null
      ? inventoryTested + inventoryFailed + inventoryBlocked + inventoryUncovered
      : null;

  const canonicalAvailable = Boolean(canonical);
  const passed = canonicalAvailable ? canonical?.passedCount ?? 0 : null;
  const failed = canonicalAvailable ? canonical?.failedProductCount ?? 0 : null;
  const executed = canonicalAvailable ? canonical?.executedCount ?? 0 : null;
  const blocked = canonicalAvailable ? canonical?.blockedCount ?? 0 : inventoryBlocked;
  const notTested = canonicalAvailable ? canonical?.notExecutedCount ?? 0 : inventoryUncovered;
  const skipped = canonicalAvailable ? canonical?.skippedCount ?? 0 : finiteNumber(byStatus?.SKIPPED);
  const notApplicable = canonicalAvailable
    ? canonical?.notApplicableCount ?? 0
    : finiteNumber(byStatus?.['NOT APPLICABLE']);
  const passRatePercent = canonicalAvailable
    ? finiteNumber(canonical?.metrics?.productPassRate.percent ?? canonical?.productPassRatePercent)
    : null;
  const passRateLabel = canonical?.metrics?.productPassRate.display ?? null;
  const productExecutionCoverageLabel = canonical?.metrics?.productExecutionCoverage.display ?? null;

  return {
    totalTests,
    executed,
    passed,
    failed,
    blocked,
    notTested,
    coveragePercent: finiteNumber(totals?.itemCoveragePercent ?? summary?.itemCoveragePercent),
    passRatePercent,
    skipped,
    notApplicable,
    untestable,
    passedExecutions: canonicalAvailable ? passed : finiteNumber(totals?.passedExecutions),
    failedExecutions: canonicalAvailable ? failed : finiteNumber(totals?.failedExecutions),
    skippedExecutions: canonicalAvailable ? skipped : finiteNumber(totals?.skippedExecutions),
    errorAutomation: canonicalAvailable ? canonical?.errorAutomationCount ?? 0 : null,
    errorEnvironment: canonicalAvailable ? canonical?.errorEnvironmentCount ?? 0 : null,
    needsReview: canonicalAvailable ? canonical?.needsReviewCount ?? 0 : null,
    scopeItems: finiteNumber(totals?.scopeItems ?? summary?.scopeItems),
    scopeCoveragePercent: finiteNumber(totals?.scopeCoveragePercent ?? summary?.scopeCoveragePercent),
    canonicalAvailable,
    passRateLabel,
    productExecutionCoverageLabel,
    definitions: {
      totalTests:
        'Official coverage testableItems — inventory items with at least one executable scenario. Not a pass count.',
      executed: canonicalAvailable
        ? 'Canonical executed outcomes — PASSED + FAILED_PRODUCT + ERROR_AUTOMATION + ERROR_ENVIRONMENT + NEEDS_REVIEW.'
        : 'Result execution counts require the canonical result store. Inventory covered items are not used as Passed.',
      passed: canonicalAvailable
        ? 'Canonical PASSED test-case outcomes. Not inventory TESTED count.'
        : 'Canonical result store was not present — Passed was not copied from inventory TESTED.',
      failed: canonicalAvailable
        ? 'Canonical FAILED_PRODUCT only. ERROR_AUTOMATION, ERROR_ENVIRONMENT, and NEEDS_REVIEW are excluded.'
        : 'Canonical result store was not present — Failed was not copied from inventory FAILED.',
      blocked: canonicalAvailable
        ? 'Canonical BLOCKED test-case outcomes.'
        : 'Official blockedCount — inventory items with status BLOCKED.',
      notTested: canonicalAvailable
        ? 'Canonical NOT_EXECUTED test-case outcomes.'
        : 'Official uncoveredItems — inventory items with status UNCOVERED.',
      coveragePercent:
        'Official itemCoveragePercent — (TESTED + FAILED) ÷ testableItems. Coverage is not pass rate.',
      passRatePercent: passRateLabel
        ?? (canonicalAvailable
          ? 'Canonical product pass rate — PASSED ÷ (PASSED + FAILED_PRODUCT). Infra errors and NEEDS_REVIEW are excluded.'
          : 'Canonical product pass rate unavailable until canonical-summary.json is written.'),
    },
    identity: {
      officialTestableFormula: 'testableItems = TESTED + FAILED + UNCOVERED',
      officialTestableLeft: totalTests,
      officialTestableRight: officialRight,
      officialTestableHolds: totalTests != null && officialRight != null ? totalTests === officialRight : null,
      fourWaySum,
      fourWayEqualsTotalTests: totalTests != null && fourWaySum != null ? totalTests === fourWaySum : null,
      fourWayNote:
        'The requested Passed + Failed + Blocked + Not Tested sum is not the official testableItems total. BLOCKED is outside the testable denominator (scopeItems = testableItems + blockedCount). This report keeps the official coverage definitions.',
    },
  };
}

function areaFromText(text: string): string {
  const upper = text.toUpperCase();
  if (upper.includes('ACCESSIBILITY') || upper.includes('A11Y')) return 'Accessibility';
  if (upper.includes('RESPONSIVE') || upper.includes('VIEWPORT')) return 'Responsive';
  if (upper.includes('VISUAL')) return 'Visual';
  if (upper.includes('CROSS-BROWSER') || upper.includes('BROWSER')) return 'Cross-Browser';
  if (upper.includes('POSTMAN') || upper.includes('API')) return 'API';
  if (upper.includes('PERFORMANCE') || upper.includes('JMETER') || upper.includes('LIGHTHOUSE')) return 'Performance';
  if (upper.includes('SECURITY')) return 'Security';
  if (upper.includes('SEO')) return 'SEO';
  if (upper.includes('CONTENT')) return 'Content';
  if (upper.includes('WORKFLOW') || upper.includes('CORRELAT')) return 'Workflow';
  if (upper.includes('PLAYWRIGHT') || upper.includes('E2E') || upper.includes('FUNCTIONAL')) return 'Functional';
  if (upper.includes('COVERAGE')) return 'Coverage';
  return 'Quality gate';
}

function buildRelease(qualityGate: QualityGateResult | null, overallStatus: string): MasterReleaseStatus {
  const gate = present(qualityGate?.status ?? overallStatus);
  const blockers = (qualityGate?.reasons ?? []).map((row) => ({
    code: row.code,
    detail: row.detail,
    area: areaFromText(`${row.code} ${row.detail}`),
  }));
  const passed = gate === 'PASS' && blockers.length === 0;
  return {
    gate,
    passed,
    hasBlockers: blockers.length > 0 || (gate != null && gate !== 'PASS'),
    headline: passed ? 'No release-blocking issues detected.' : 'Release blockers detected.',
    blockers,
  };
}

function buildKeyFindings(input: {
  release: MasterReleaseStatus;
  qualityGate: QualityGateResult | null;
  riskAreas: RiskArea[];
  moduleFindings: Array<{ area: string; findings: ArtifactFinding[] }>;
}): MasterKeyFinding[] {
  const rows: MasterKeyFinding[] = [];
  const seen = new Set<string>();

  const push = (area: string, finding: string, severity: string, status: string, sourceId: string) => {
    const key = `${area}|${finding}`;
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({
      index: rows.length + 1,
      area,
      finding,
      severity,
      status,
      sourceId,
    });
  };

  for (const blocker of input.release.blockers) {
    push(blocker.area, blocker.detail, UNCLASSIFIED_SEVERITY, input.release.gate ?? 'FAIL', blocker.code);
  }

  for (const suite of input.qualityGate?.requiredSuites ?? []) {
    const display = displaySectionStatus(suite.status);
    if (display === 'FAIL' || display === 'BLOCKED' || display === 'NOT TESTED') {
      push(
        areaFromText(suite.label),
        suite.detail ? `${suite.label} is ${suite.status} (${suite.detail})` : `${suite.label} is ${suite.status}`,
        UNCLASSIFIED_SEVERITY,
        display,
        `suite:${suite.label}`
      );
    }
  }

  for (const risk of input.riskAreas) {
    push(
      areaFromText(`${risk.category} ${risk.title}`),
      `${risk.title} — ${risk.reason}`,
      risk.severity ? documentedSeverityLabel({ severity: risk.severity }) : UNCLASSIFIED_SEVERITY,
      risk.category === 'failed' ? 'FAIL' : risk.category === 'blocked' ? 'BLOCKED' : 'NOT TESTED',
      risk.id
    );
  }

  for (const group of input.moduleFindings) {
    for (const finding of group.findings) {
      const status = String(finding.status ?? '').toUpperCase();
      if (status !== 'FAIL' && status !== 'FAILED' && status !== 'BLOCKED') continue;
      const severity = documentedSeverityLabel(finding);
      if (severity !== 'Critical' && severity !== 'High') continue;
      push(
        group.area,
        present(finding.actual ?? finding.detail ?? finding.title ?? finding.rule ?? finding.id) ?? 'Recorded finding',
        severity,
        displaySectionStatus(finding.status),
        asDisplay(finding.id ?? finding.rule ?? finding.testId)
      );
    }
  }

  return rows;
}

function defectGroup(severity: string, releaseBlocking: boolean): MasterDefect['group'] {
  if (releaseBlocking || severity === 'Critical') return 'Critical / Release Blocking';
  if (severity === 'High') return 'High';
  if (severity === 'Medium') return 'Medium';
  if (severity === 'Low') return 'Low';
  return 'Unclassified';
}

type DefectMember = RootCauseMember & { status: string; fromFailures: boolean; evidence: string };

const SEVERITY_ORDER = ['Critical', 'High', 'Medium', 'Low', 'Informational'];

function highestSeverity(labels: string[]): string {
  for (const level of SEVERITY_ORDER) {
    if (labels.includes(level)) return level;
  }
  return labels.find((label) => label !== UNCLASSIFIED_SEVERITY) ?? UNCLASSIFIED_SEVERITY;
}

function isNetworkFailure(failure: FailureRecordLike): boolean {
  return String(failure.ownerClassification ?? '').trim().toUpperCase() === 'NETWORK';
}

export function buildNetworkNotice(failures: FailuresSummaryLike | null): string | null {
  const tests = new Set(
    (failures?.failures ?? []).filter(isNetworkFailure).map((row) => asDisplay(row.testId ?? row.id))
  );
  if (tests.size === 0) return null;
  return `${tests.size} tests failed due to network/DNS errors and were excluded from defects and pass rate. Re-run; if persistent, check the site's DNS.`;
}

/** FAIL and BLOCKED never share a root cause, so status is part of the signature. */
function rootCauseMembers(
  failures: FailuresSummaryLike | null,
  moduleFindings: Array<{ area: string; findings: ArtifactFinding[] }>
): DefectMember[] {
  const members: DefectMember[] = [];
  for (const failure of failures?.failures ?? []) {
    if (isNetworkFailure(failure)) continue;
    const area = areaFromText(asDisplay(failure.source ?? failure.evidence?.specFile));
    const evidence = asDisplay(
      failure.evidence?.screenshotPath ?? failure.evidence?.tracePath ?? failure.evidence?.logPath ?? failure.evidence?.specFile
    );
    for (const member of membersFromFailure(failure, area)) {
      members.push({ ...member, signature: `FAIL|${member.signature}`, status: 'FAIL', fromFailures: true, evidence });
    }
  }
  for (const group of moduleFindings) {
    for (const finding of group.findings) {
      const status = displaySectionStatus(finding.status);
      if (status !== 'FAIL' && status !== 'BLOCKED') continue;
      const member = memberFromFinding(finding, group.area);
      members.push({
        ...member,
        signature: `${status}|${member.signature}`,
        status,
        fromFailures: false,
        evidence: asDisplay(finding.page ?? finding.pagePath),
      });
    }
  }
  return members;
}

function buildDefects(input: {
  release: MasterReleaseStatus;
  failures: FailuresSummaryLike | null;
  riskAreas: RiskArea[];
  moduleFindings: Array<{ area: string; findings: ArtifactFinding[] }>;
}): MasterDefect[] {
  const defects: MasterDefect[] = [];
  const seen = new Set<string>();

  const push = (
    row: Omit<MasterDefect, 'group' | 'pages' | 'browsers' | 'rawIds' | 'rule' | 'selector'> &
      Partial<Pick<MasterDefect, 'pages' | 'browsers' | 'rawIds' | 'rule' | 'selector'>> & {
        releaseBlocking?: boolean;
        dedupeKey?: string;
      }
  ) => {
    const key = row.dedupeKey ?? `${row.id}|${row.area}|${row.description}`;
    if (seen.has(key)) return;
    seen.add(key);
    defects.push({
      id: row.id,
      area: row.area,
      description: row.description,
      severity: row.severity,
      status: row.status,
      evidence: row.evidence,
      fromFailures: row.fromFailures,
      pages: row.pages ?? [],
      browsers: row.browsers ?? [],
      rawIds: row.rawIds ?? [],
      rule: row.rule ?? null,
      selector: row.selector ?? null,
      group: defectGroup(row.severity, row.releaseBlocking === true),
    });
  };

  for (const blocker of input.release.blockers) {
    push({
      id: blocker.code,
      area: blocker.area,
      description: blocker.detail,
      severity: UNCLASSIFIED_SEVERITY,
      status: input.release.gate ?? 'FAIL',
      evidence: 'orchestrator/quality-gate.json',
      fromFailures: false,
      releaseBlocking: true,
    });
  }

  for (const group of groupByRootCause(rootCauseMembers(input.failures, input.moduleFindings))) {
    const first = group.members[0]!;
    push({
      dedupeKey: `root-cause|${group.signature}`,
      id: group.rawIds[0] ?? NOT_AVAILABLE,
      area: group.areas.join(' / '),
      description: present(group.label) ?? (first.fromFailures ? 'Recorded failure' : 'Recorded finding'),
      severity: highestSeverity(group.members.map((row) => documentedSeverityLabel({ severity: row.severity ?? undefined, impact: row.impact ?? undefined }))),
      status: first.status,
      evidence: group.members.map((row) => row.evidence).find((value) => value !== NOT_AVAILABLE) ?? NOT_AVAILABLE,
      fromFailures: group.members.some((row) => row.fromFailures),
      pages: group.pages,
      browsers: group.browsers,
      rawIds: group.rawIds,
      rule: first.rule,
      selector: first.selector,
    });
  }

  for (const risk of input.riskAreas) {
    push({
      id: risk.id,
      area: areaFromText(`${risk.category} ${risk.title}`),
      description: `${risk.title} — ${risk.reason}`,
      severity: documentedSeverityLabel({ severity: risk.severity }),
      status: risk.category === 'failed' ? 'FAIL' : risk.category === 'blocked' ? 'BLOCKED' : 'NOT TESTED',
      evidence: risk.itemIds?.length ? risk.itemIds.join(', ') : `coverage risk area (${risk.itemCount} item(s))`,
      fromFailures: false,
    });
  }

  return defects;
}

function absoluteUrl(page: string, baseUrl: string): string {
  try {
    return new URL(page, baseUrl).href;
  } catch {
    return page;
  }
}

/**
 * Only root-cause defects (backed by raw rows) with a configured fix become actions.
 * Quality-gate and coverage-risk rows only restate a status, so they stay in the defect list.
 */
function buildRecommendedActions(
  defects: MasterDefect[],
  baseUrl: string,
  config: RemediationConfig
): { actions: MasterRecommendedAction[]; unremediatedDefectIds: string[] } {
  const severityOrder: RemediationSeverity[] = ['High', 'Medium', 'Low'];
  const drafts: Array<Omit<MasterRecommendedAction, 'index'>> = [];
  const unremediatedDefectIds: string[] = [];
  for (const defect of defects) {
    if (!defect.rawIds.length) continue;
    const remediation = remediationFor(defect, config);
    if (!remediation.fix) {
      unremediatedDefectIds.push(defect.id);
      continue;
    }
    drafts.push({
      severity: remediation.severity,
      defectOrTestId: defect.id,
      area: defect.area,
      whatFailed: defect.selector ? `${defect.description} — selector ${defect.selector}` : defect.description,
      affectedUrls: defect.pages.map((page) => absoluteUrl(page, baseUrl)),
      affectedPageCount: defect.pages.length,
      fix: remediation.fix,
    });
  }
  const actions = drafts
    .map((row, order) => ({ row, order }))
    .sort(
      (a, b) =>
        severityOrder.indexOf(a.row.severity) - severityOrder.indexOf(b.row.severity) ||
        b.row.affectedPageCount - a.row.affectedPageCount ||
        a.order - b.order
    )
    .map(({ row }, index) => ({ ...row, index: index + 1 }));
  return { actions, unremediatedDefectIds };
}

export function retestCurrentStatus(original?: string, retest?: string, final?: string): string {
  const orig = String(original ?? '').toUpperCase();
  const ret = String(retest ?? '').toUpperCase();
  if (ret === 'PASS') return 'Fixed';
  if (ret === 'FAIL' && orig === 'FAIL') return 'Still failing';
  if (ret === 'FAIL' && orig !== 'FAIL') return 'Newly failing';
  if (!ret || ret === 'NOT_EXECUTED' || ret === 'SKIPPED' || ret === NOT_AVAILABLE) return 'Not retested';
  return asDisplay(retest ?? final);
}

function buildRetestRows(retest: RetestSummaryLike | null): MasterRetestRow[] {
  return (retest?.items ?? []).map((row) => ({
    test: asDisplay(row.title ?? row.testId ?? row.id ?? row.originalFailureId),
    original: asDisplay(row.originalStatus),
    retest: asDisplay(row.retestStatus),
    currentStatus: retestCurrentStatus(row.originalStatus, row.retestStatus, row.finalStatus),
  }));
}

function buildScope(stages: StageLike[]): MasterScopeBreakdown {
  const included: string[] = [];
  const notExecuted: string[] = [];
  const blocked: string[] = [];
  for (const stage of stages) {
    const label = present(stage.name ?? stage.key);
    if (!label) continue;
    const status = String(stage.status ?? '').toUpperCase();
    if (status === 'BLOCKED') blocked.push(`${label} — ${present(stage.reason) ?? 'BLOCKED'}`);
    else if (status === 'NOT_EXECUTED') notExecuted.push(`${label}${stage.reason ? ` — ${stage.reason}` : ''}`);
    else if (status) included.push(`${label} (${stage.status})`);
  }
  return { included, notExecuted, blocked };
}

function buildFailureDistribution(failures: FailuresSummaryLike | null): MasterFailureDistributionRow[] {
  const classById = new Map((failures?.failures ?? []).map((row) => [asDisplay(row.id ?? row.testId), row.classification]));
  const defectsByClass = new Map<string, number>();
  for (const group of groupByRootCause(rootCauseMembers(failures, []))) {
    const category = classById.get(group.rawIds[0] ?? '');
    if (category) defectsByClass.set(category, (defectsByClass.get(category) ?? 0) + 1);
  }
  return Object.entries(failures?.byClass ?? {})
    .map(([category, raw]) => ({
      category,
      count: defectsByClass.get(category) ?? 0,
      rawCount: finiteNumber(raw) ?? 0,
    }))
    .filter((row) => row.rawCount > 0)
    .sort((a, b) => b.count - a.count || b.rawCount - a.rawCount);
}

function formatCount(value: number | undefined): string {
  return value == null ? NOT_AVAILABLE : String(value);
}

export function buildDomainMatrix(
  sections: Array<{ id: string; status: string; displayStatus?: string }>,
  coverage: CoverageReport | CoverageSummary | null
): MasterDomainMatrixRow[] {
  const dimensions: DimensionCoverage[] = coverage?.dimensions ?? [];
  return QA_DOMAIN_AREAS.map((area) => {
    const section = sections.find((row) => row.id === area.sectionId);
    const sectionStatus = displaySectionStatus(section?.displayStatus ?? section?.status);
    const dimensionId = area.dimensionIds.length === 1 ? area.dimensionIds[0] : undefined;
    const dimension = dimensionId ? dimensions.find((row) => row.id === dimensionId) : undefined;
    if (!dimension) {
      return {
        area: area.area,
        sectionId: area.sectionId,
        tested: NOT_AVAILABLE,
        passed: NOT_AVAILABLE,
        failed: NOT_AVAILABLE,
        blocked: NOT_AVAILABLE,
        notTested: sectionStatus === 'NOT TESTED' ? 'NOT TESTED' : NOT_AVAILABLE,
        coverage: NOT_AVAILABLE,
        sectionStatus,
      };
    }
    return {
      area: area.area,
      sectionId: area.sectionId,
      tested: formatCount(dimension.covered),
      passed: formatCount(dimension.byStatus?.TESTED),
      failed: formatCount(dimension.byStatus?.FAILED),
      blocked: formatCount(dimension.byStatus?.BLOCKED),
      notTested: formatCount(dimension.byStatus?.UNCOVERED),
      coverage: `${dimension.coveragePercent}%`,
      sectionStatus,
    };
  });
}

function buildCover(input: MasterSummarySources, release: MasterReleaseStatus): MasterCoverMeta {
  return {
    title: 'MASTER QA REPORT',
    applicationName: present(input.projectName),
    applicationUrl: present(input.baseUrl),
    executionDateTime: present(input.startTime),
    executionLongDate: present(input.startTime) ? formatPktLongDate(input.startTime) : null,
    reportVersion: present(input.reportVersion),
    frameworkVersion: present(input.frameworkVersion),
    testRunId: present(input.executionId),
    environment: present(input.environment),
    releaseStatus: release.gate,
  };
}

function buildMethodology(input: MasterSummarySources, kpis: MasterKpiSnapshot): MasterNormalizedSummary['methodology'] {
  return {
    interpretationRules: [
      'PASS is recorded only when an executed check passed. NOT TESTED and BLOCKED are never rendered as PASS.',
      'FAIL is recorded when an executed check failed or a required suite is PARTIAL/FAIL. Failures are not omitted.',
      'BLOCKED means execution could not proceed because of environment, safety, or dependency constraints.',
      'NOT TESTED / NOT_EXECUTED means no test execution was performed for that item or domain.',
      'N/A / NOT APPLICABLE means the check does not apply to the discovered target.',
      'Item coverage is not pass rate. Product-complete is not claimed from coverage percent alone.',
      'Severity labels are taken only from documented artifact fields (critical/P0, high/P1/serious, medium/P2/moderate, low/P3/minor, info). Otherwise severity is Unclassified.',
      'Quality gate overall is PASS, FAIL, or BLOCKED. WARNING is never treated as PASS.',
      `Timezone for this report is ${PKT_TIMEZONE} (${PKT_OFFSET}). PST in this project means Pakistan Standard Time.`,
    ],
    officialFormulas: [
      kpis.identity.officialTestableFormula,
      kpis.definitions.totalTests,
      kpis.definitions.executed,
      kpis.definitions.passed,
      kpis.definitions.failed,
      kpis.definitions.blocked,
      kpis.definitions.notTested,
      kpis.definitions.coveragePercent,
      kpis.definitions.passRatePercent,
      kpis.identity.fourWayNote,
      present(input.coverageFormula) ?? 'Coverage formula was not present in the coverage artifact.',
    ],
    knownLimitations: input.limitations,
    configuration: [
      { label: 'Application / project name', value: asDisplay(input.projectName) },
      { label: 'Base URL', value: asDisplay(input.baseUrl) },
      { label: 'Test run ID', value: asDisplay(input.executionId) },
      { label: 'Start', value: asDisplay(input.startTime) },
      { label: 'End', value: asDisplay(input.endTime) },
      { label: 'Duration', value: formatDurationBetween(input.startTime, input.endTime) },
      { label: 'Environment', value: asDisplay(input.environment) },
      { label: 'Framework version', value: asDisplay(input.frameworkVersion) },
      { label: 'Report template version', value: asDisplay(input.reportVersion) },
      { label: 'Browsers', value: input.browsers.length ? input.browsers.join(', ') : NOT_AVAILABLE },
      { label: 'Test suite', value: asDisplay(input.testSuite) },
      { label: 'Timezone', value: `${PKT_TIMEZONE} (${PKT_OFFSET})` },
    ].filter((row) => row.value !== NOT_AVAILABLE),
  };
}

export function buildMasterNormalizedSummary(input: MasterSummarySources): MasterNormalizedSummary {
  const kpis = buildKpiSnapshot(input.coverage, input.canonical);
  const release = buildRelease(input.qualityGate, input.overallStatus);
  const riskAreas = input.coverage?.riskAreas ?? [];
  const keyFindings = buildKeyFindings({
    release,
    qualityGate: input.qualityGate,
    riskAreas,
    moduleFindings: input.moduleFindings,
  });
  const defects = buildDefects({
    release,
    failures: input.failures,
    riskAreas,
    moduleFindings: input.moduleFindings,
  });
  const defectsByGroup: MasterNormalizedSummary['defectsByGroup'] = {
    'Critical / Release Blocking': defects.filter((row) => row.group === 'Critical / Release Blocking'),
    High: defects.filter((row) => row.group === 'High'),
    Medium: defects.filter((row) => row.group === 'Medium'),
    Low: defects.filter((row) => row.group === 'Low'),
    Unclassified: defects.filter((row) => row.group === 'Unclassified'),
  };
  const { actions: recommendedActions, unremediatedDefectIds } = buildRecommendedActions(
    defects,
    input.baseUrl,
    input.remediation ?? loadRemediationConfig()
  );
  return {
    kpis,
    cover: buildCover(input, release),
    release,
    networkNotice: buildNetworkNotice(input.failures),
    canonicalNotice: input.canonicalUnavailable
      ? `CANONICAL DATA UNAVAILABLE: ${input.canonicalUnavailable}. Run npm run analyze:failures.`
      : canonicalMixedRunsLine(input.canonical ?? null),
    keyFindings,
    defects,
    defectsByGroup,
    recommendedActions,
    unremediatedDefectIds,
    domainMatrix: [],
    scope: buildScope(input.stages),
    failureDistribution: buildFailureDistribution(input.failures),
    retestRows: buildRetestRows(input.retest),
    limitations: input.limitations,
    methodology: buildMethodology(input, kpis),
  };
}

export function kpiCardValue(value: number | null, suffix = ''): string {
  if (value == null) return NOT_AVAILABLE;
  return suffix ? `${value}${suffix}` : String(value);
}
