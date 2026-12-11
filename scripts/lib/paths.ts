import path from 'path';

export const ROOT = path.resolve(__dirname, '../..');

/** Section 2.6 source — generated-check suite JSON only. Suites no longer share reports/playwright/results.json. */
export const generatedCheckResultsPath = path.join(
  ROOT,
  'reports',
  'playwright',
  'generated-check',
  'results.json'
);

export const PATHS = {
  root: ROOT,
  config: path.join(ROOT, 'qa.config.json'),
  /**
   * Human edit surface for generated unique cases (include/exclude/override).
   * Optional — absence means no overrides. Not secrets; safe to commit when used.
   */
  generatedOverrides: path.join(ROOT, 'qa.generated-overrides.json'),
  /**
   * Last CLI `--url` / positional target. Gitignored. qa:clean must never delete this —
   * qa:all starts with clean, and the next run without `--url` must reuse this origin.
   */
  lastTarget: path.join(ROOT, 'qa.last-target.json'),
  generatedEnv: path.join(ROOT, 'config', 'generated.env'),
  postmanCollection: path.join(ROOT, 'tests', 'api', 'postman', 'collections', 'qa-automation-api.json'),
  postmanEnvironment: path.join(ROOT, 'tests', 'api', 'postman', 'environments', 'local.json'),
  postmanExport: path.join(ROOT, 'postman', 'QA-Automation-API.postman_collection.json'),
  postmanExportEnvironment: path.join(
    ROOT,
    'postman',
    'QA-Automation-API.postman_environment.json'
  ),
  jmeterPlan: path.join(ROOT, 'tests', 'performance', 'load-test.jmx'),
  jmeterPlansDir: path.join(ROOT, 'tests', 'performance', 'jmeter'),
  jmeterSummary: path.join(ROOT, 'reports', 'jmeter', 'summary.json'),
  jmeterFindings: path.join(ROOT, 'reports', 'jmeter', 'findings.md'),
  jmeterResults: path.join(ROOT, 'reports', 'jmeter', 'results.jtl'),
  lighthouseSummary: path.join(ROOT, 'reports', 'lighthouse', 'summary.json'),
  lighthouseFindings: path.join(ROOT, 'reports', 'lighthouse', 'findings.md'),
  uiPerformanceSummary: path.join(ROOT, 'reports', 'performance', 'summary.json'),
  uiPerformanceFindings: path.join(ROOT, 'reports', 'performance', 'findings.md'),
  performanceStageSummary: path.join(ROOT, 'reports', 'performance', 'stage.json'),
  generatedCheckResultsPath,
  allureResults: path.join(ROOT, 'reports', 'allure', 'results'),
  allureReport: path.join(ROOT, 'reports', 'allure', 'report'),
  allureHistory: path.join(ROOT, 'reports', 'allure', 'history'),
  reportIndexJson: path.join(ROOT, 'reports', 'summary', 'report-index.json'),
  reportRawIndexMd: path.join(ROOT, 'reports', 'summary', 'raw-index.md'),
  reports: {
    root: path.join(ROOT, 'reports'),
    allure: path.join(ROOT, 'reports', 'allure'),
    postman: path.join(ROOT, 'reports', 'postman'),
    jmeter: path.join(ROOT, 'reports', 'jmeter'),
    lighthouse: path.join(ROOT, 'reports', 'lighthouse'),
    performance: path.join(ROOT, 'reports', 'performance'),
    playwright: path.join(ROOT, 'reports', 'playwright'),
    visual: path.join(ROOT, 'reports', 'visual'),
    responsive: path.join(ROOT, 'reports', 'responsive'),
    crossBrowser: path.join(ROOT, 'reports', 'cross-browser'),
    accessibility: path.join(ROOT, 'reports', 'accessibility'),
    workflows: path.join(ROOT, 'reports', 'workflows'),
    security: path.join(ROOT, 'reports', 'security'),
    dependencies: path.join(ROOT, 'reports', 'dependencies'),
    seo: path.join(ROOT, 'reports', 'seo'),
    content: path.join(ROOT, 'reports', 'content'),
    consoleNetwork: path.join(ROOT, 'reports', 'console-network'),
    intelligence: path.join(ROOT, 'reports', 'intelligence'),
    integration: path.join(ROOT, 'reports', 'integration'),
    contract: path.join(ROOT, 'reports', 'contract'),
    database: path.join(ROOT, 'reports', 'database'),
    smoke: path.join(ROOT, 'reports', 'smoke'),
    sanity: path.join(ROOT, 'reports', 'sanity'),
    regression: path.join(ROOT, 'reports', 'regression'),
    reliability: path.join(ROOT, 'reports', 'reliability'),
    resilience: path.join(ROOT, 'reports', 'resilience'),
    deployment: path.join(ROOT, 'reports', 'deployment'),
    localization: path.join(ROOT, 'reports', 'localization'),
    ai: path.join(ROOT, 'reports', 'ai'),
    productionVerification: path.join(ROOT, 'reports', 'production-verification'),
    failures: path.join(ROOT, 'reports', 'failures'),
    retest: path.join(ROOT, 'reports', 'retest'),
    summary: path.join(ROOT, 'reports', 'summary'),
    orchestrator: path.join(ROOT, 'reports', 'orchestrator'),
    auth: path.join(ROOT, 'reports', 'auth'),
    discovery: path.join(ROOT, 'reports', 'discovery'),
    quality: path.join(ROOT, 'reports', 'quality'),
    coverage: path.join(ROOT, 'reports', 'coverage'),
    /**
     * Shared current-run artifact root for all engines (screenshots, logs, HAR, traces, …).
     * Kind is a filename prefix — not a per-engine subdirectory. qa:clean may wipe this tree.
     */
    evidence: path.join(ROOT, 'reports', 'evidence'),
    /** KPI trend archive — qa:clean must never remove this tree. */
    history: path.join(ROOT, 'reports', 'history'),
  },
  reportsHistory: path.join(ROOT, 'reports', 'history'),
  visualBaselinesDir: path.join(ROOT, 'visual-baselines'),
  discoveryFile: path.join(ROOT, 'reports', 'discovery', 'discovery.json'),
  authenticationDiscoveryFile: path.join(ROOT, 'reports', 'discovery', 'authentication-discovery.json'),
  authenticationOrchestrationFile: path.join(ROOT, 'reports', 'discovery', 'authentication-orchestration.json'),
  inventoryFile: path.join(ROOT, 'reports', 'discovery', 'inventory.json'),
  plannedChecksFile: path.join(ROOT, 'reports', 'discovery', 'planned-checks.json'),
  exploratoryScenariosFile: path.join(ROOT, 'reports', 'discovery', 'exploratory-scenarios.json'),
  exploratoryResultsFile: path.join(ROOT, 'reports', 'discovery', 'exploratory-results.json'),
  explorationPromotionsFile: path.join(ROOT, 'reports', 'discovery', 'exploration-promotion-proposals.json'),
  uiChecksFile: path.join(ROOT, 'reports', 'discovery', 'ui-checks.json'),
  gatedCheckOutcomesFile: path.join(ROOT, 'reports', 'discovery', 'gated-check-outcomes.json'),
  seoFile: path.join(ROOT, 'reports', 'discovery', 'seo.json'),
  siteClassificationFile: path.join(ROOT, 'reports', 'intelligence', 'site-classification.json'),
  publicClassificationFile: path.join(ROOT, 'reports', 'intelligence', 'public-classification.json'),
  classificationRefreshFile: path.join(ROOT, 'reports', 'intelligence', 'classification-refresh.json'),
  executionPlanFile: path.join(ROOT, 'reports', 'intelligence', 'execution-plan.json'),
  planValidationFile: path.join(ROOT, 'reports', 'intelligence', 'plan-validation.json'),
  generatedSpecsDir: path.join(ROOT, 'tests', 'e2e', 'generated'),
  fixturesSiteDir: path.join(ROOT, 'fixtures', 'site'),
  discoveryDir: path.join(ROOT, 'discovery'),
  pageMapFile: path.join(ROOT, 'discovery', 'page-map.json'),
  uiInventoryFile: path.join(ROOT, 'discovery', 'ui-inventory.json'),
  workflowInventoryFile: path.join(ROOT, 'discovery', 'workflow-inventory.json'),
  apiInventoryFile: path.join(ROOT, 'discovery', 'api-inventory.json'),
  /** Normalized ten-category discovery inventory (evidence-only; never invents). */
  discoveryInventoryFile: path.join(ROOT, 'discovery', 'discovery-inventory.json'),
  /** Discovery → generation contract (ScreenInventory projection). Same directory as discovery-inventory. */
  generationInventoryFile: path.join(ROOT, 'discovery', 'generation-inventory.json'),
  /**
   * Stable test-case identity registry (TC- + sha256). Survives qa:clean —
   * not a temp discovery inventory JSON. Used for regression / historical reporting.
   */
  testCaseIdentitiesFile: path.join(ROOT, 'discovery', 'test-case-identities.json'),
  qualityChecksFile: path.join(ROOT, 'reports', 'quality', 'quality-checks.json'),
  orchestratorUniversalFlow: path.join(ROOT, 'reports', 'orchestrator', 'universal-qa-flow.json'),
  orchestratorQualityGate: path.join(ROOT, 'reports', 'orchestrator', 'quality-gate.json'),
  orchestratorPhasePlan: path.join(ROOT, 'reports', 'orchestrator', 'phase-plan.json'),
  orchestratorEngineSelection: path.join(ROOT, 'reports', 'orchestrator', 'engine-selection.json'),
  orchestratorNormalizedResults: path.join(ROOT, 'reports', 'orchestrator', 'normalized-results.json'),
  orchestratorAssertions: path.join(ROOT, 'reports', 'orchestrator', 'assertions.json'),
  /** Canonical result store (attempts + final outcomes). Source of truth for run totals. */
  canonicalResultsFile: path.join(ROOT, 'reports', 'orchestrator', 'canonical-results.json'),
  canonicalSummaryFile: path.join(ROOT, 'reports', 'orchestrator', 'canonical-summary.json'),
  metricsFile: path.join(ROOT, 'reports', 'orchestrator', 'metrics.json'),
  /**
   * Reconciled stage view from per-suite artifacts. Does not overwrite summary.json —
   * written when report:final detects a partial/stale orchestrator run.
   */
  orchestratorReconciledSummary: path.join(ROOT, 'reports', 'orchestrator', 'reconciled-summary.json'),
  executionIdentityFile: path.join(ROOT, 'reports', 'orchestrator', 'execution-identity.json'),
  coverageJsonFile: path.join(ROOT, 'reports', 'coverage', 'coverage.json'),
  authenticationCoverageFile: path.join(ROOT, 'reports', 'coverage', 'authentication-coverage.json'),
  sessionLifecycleFile: path.join(ROOT, 'reports', 'auth', 'session-lifecycle.json'),
  /** Fixture self-check only. Not product authentication evidence. */
  fixtureSessionLifecycleFile: path.join(ROOT, 'reports', 'auth', 'fixture-self-check', 'session-lifecycle.json'),
  sessionLifecycleSummaryFile: path.join(ROOT, 'reports', 'auth', 'summary.json'),
  coverageSummaryFile: path.join(ROOT, 'reports', 'coverage', 'summary.json'),
  coverageRiskAreasFile: path.join(ROOT, 'reports', 'coverage', 'risk-areas.json'),
  coverageDimensionsFile: path.join(ROOT, 'reports', 'coverage', 'dimensions.json'),
  coverageFindingsDoc: path.join(ROOT, 'reports', 'coverage', 'findings.md'),
  /** Screen × scenario inventory counts (plan rows) — not a second coverage percent formula. */
  screenCoverageMatrixFile: path.join(ROOT, 'reports', 'coverage', 'screen-coverage-matrix.json'),
  screenCoverageMatrixDoc: path.join(ROOT, 'reports', 'coverage', 'screen-coverage-matrix.md'),
  /** Per planned-check traces + gaps (Project→Screen→Element→…→Result). Absent when no planned-checks. */
  testCaseTraceFile: path.join(ROOT, 'reports', 'coverage', 'test-case-trace.json'),
  /**
   * Deduped unique test cases from planned checks (post-pass).
   * planned-checks.json retains the full pre-dedupe audit; this file is the unique set.
   */
  uniqueTestCasesFile: path.join(ROOT, 'reports', 'coverage', 'unique-test-cases.json'),
  /** Filtered unique cases from `npm run qa -- --generate-tests` (not PASS / not executed). */
  generatedTestsFile: path.join(ROOT, 'reports', 'coverage', 'generated-tests.json'),
  /**
   * Discovery completeness (screens/elements/cases + gaps). Written only when
   * planned-checks.json exists — never a fake zero report without a plan.
   */
  completenessReportFile: path.join(ROOT, 'reports', 'coverage', 'completeness-report.json'),
  completenessReportDoc: path.join(ROOT, 'reports', 'coverage', 'completeness-report.txt'),
  /**
   * Five separate measurements (discovery / generation / execution / pass rate /
   * requirement). Never treats generation as the other percents.
   */
  coverageSeparationFile: path.join(ROOT, 'reports', 'coverage', 'coverage-separation.json'),
  coverageSeparationDoc: path.join(ROOT, 'reports', 'coverage', 'coverage-separation.txt'),
  testInventoryDoc: path.join(ROOT, 'docs', 'test-inventory.md'),
  coverageMatrixDoc: path.join(ROOT, 'docs', 'coverage-matrix.md'),
  uncoveredItemsDoc: path.join(ROOT, 'docs', 'uncovered-test-items.md'),
  docsQaTestResultsInput: path.join(ROOT, 'docs', 'input', 'qa-test-results'),
  docsQaTestResultsOutput: path.join(ROOT, 'docs', 'output', 'qa-test-results'),
  docsQaTestResultsLatest: path.join(ROOT, 'docs', 'output', 'qa-test-results', 'latest.json'),
  jenkinsDir: path.join(ROOT, 'jenkins'),
  jenkinsfile: path.join(ROOT, 'jenkins', 'Jenkinsfile'),
  jenkinsfileRegression: path.join(ROOT, 'jenkins', 'Jenkinsfile.regression'),
  jenkinsfilePerformance: path.join(ROOT, 'jenkins', 'Jenkinsfile.performance'),
};

/** Dated professional pack folders for one run. Never delete sibling timestamp folders. */
export function qaTestResultsStampDirs(timestamp: string): { input: string; output: string } {
  return {
    input: path.join(PATHS.docsQaTestResultsInput, timestamp),
    output: path.join(PATHS.docsQaTestResultsOutput, timestamp),
  };
}
