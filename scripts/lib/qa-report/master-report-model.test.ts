import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { generateMasterQaReport } from '../../reporting/generate-master-report';
import {
  archiveToHistory,
  MASTER_QA_REPORT_HTML,
  MASTER_QA_REPORT_JSON,
  type ExecutionIdentity,
} from './execution-archive';
import { generateMasterReportHtml } from './master-report-html';
import { MASTER_NUMBERED_SECTION_COUNT, MASTER_SECTION_DEFS, buildMasterReportModel } from './master-report-model';
import { PKT_OFFSET, PKT_TIMEZONE } from './timestamps';

function tmpDir(label: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `qa-master-report-${label}-`));
}

function identity(folderPath: string): ExecutionIdentity {
  return {
    executionId: 'QA-Automation_2026-09-18_17-59-36_PKT',
    folderName: 'QA-Automation_2026-09-18_17-59-36_PKT',
    folderPath,
    projectName: 'QA Automation',
    websiteName: 'QA Automation',
    baseUrl: 'https://schiwo.intactinternational.ae/',
    projectNameSource: 'config',
    websiteNameSource: 'config',
    hostnameFallback: false,
    startTime: '2026-09-18T17:59:36+05:00',
    timestamp: '2026-09-18_17-59-36',
    timezone: PKT_TIMEZONE,
    timezoneOffset: PKT_OFFSET,
    testSuite: 'qa:all',
    startedAtMs: Date.parse('2026-09-18T12:59:36.000Z'),
  };
}

describe('master report sections', () => {
  it('defines the 27 numbered sections plus appendices A–F in the release-readiness order', () => {
    assert.equal(MASTER_NUMBERED_SECTION_COUNT, 27);
    assert.equal(MASTER_SECTION_DEFS.length, 33);
    assert.deepEqual(
      MASTER_SECTION_DEFS.map((row) => row.title),
      [
        'EXECUTIVE SUMMARY',
        'KEY FINDINGS',
        'QA EXECUTION INFORMATION',
        'TEST SCOPE & ENVIRONMENT',
        'APPLICATION DISCOVERY',
        'AUTHENTICATION',
        'COVERAGE',
        'WEBSITE CLASSIFICATION & QA STRATEGY',
        'FUNCTIONAL UI / E2E',
        'RESPONSIVE TESTING',
        'CROSS-BROWSER TESTING',
        'VISUAL TESTING',
        'ACCESSIBILITY TESTING',
        'API TESTING',
        'UI/API CORRELATION',
        'PERFORMANCE TESTING',
        'SECURITY QA',
        'SEO QA',
        'CONTENT QA',
        'CONSOLE ERRORS & FAILED REQUESTS',
        'WORKFLOW TESTING',
        'DEFECT / RISK SUMMARY',
        'FAILURE ANALYSIS',
        'RETEST RESULTS',
        'RECOMMENDED ACTIONS',
        'FINAL COVERAGE MATRIX',
        'RELEASE QUALITY ASSESSMENT',
        'APPENDIX A — TEST CASE DETAILS',
        'APPENDIX B — FAILURE EVIDENCE',
        'APPENDIX C — SCREENSHOTS / VISUAL EVIDENCE',
        'APPENDIX D — API EVIDENCE',
        'APPENDIX E — BROWSER / VIEWPORT MATRIX',
        'APPENDIX F — CONFIGURATION & METHODOLOGY',
      ]
    );
  });

  it('marks missing modules NOT_EXECUTED and does not invent a product name or coverage', () => {
    const folder = tmpDir('empty');
    const reportsRoot = tmpDir('empty-reports');
    const model = buildMasterReportModel({
      identity: identity(folder),
      folderPath: folder,
      reportsRoot,
    });
    assert.equal(model.projectName, 'QA Automation');
    assert.equal(model.projectNameSource, 'config');
    assert.notEqual(model.projectName, 'Schiwo');
    assert.equal(model.timezone, 'Asia/Karachi');
    assert.equal(model.timezoneOffset, '+05:00');
    assert.equal(model.sections.length, 33);
    const intelligence = model.sections.find((row) => row.id === 'website-intelligence');
    assert.equal(intelligence?.status, 'NOT_EXECUTED');
    const defs = MASTER_SECTION_DEFS.map((row) => row.id);
    assert.ok(defs.indexOf('website-intelligence') > defs.indexOf('coverage'));
    assert.ok(defs.indexOf('website-intelligence') < defs.indexOf('functional-ui-e2e'));
    assert.equal(model.summary.kpis.totalTests, null);
    assert.equal(model.sections.find((row) => row.id === 'release-quality-assessment')?.title, 'RELEASE QUALITY ASSESSMENT');
    const discovery = model.sections.find((row) => row.id === 'application-discovery');
    const coverage = model.sections.find((row) => row.id === 'coverage');
    const api = model.sections.find((row) => row.id === 'api-testing');
    assert.equal(discovery?.status, 'NOT_EXECUTED');
    assert.equal(discovery?.dataAvailable, false);
    assert.match(discovery?.unavailableReason ?? '', /not present|not invented/i);
    assert.equal(coverage?.status, 'NOT_EXECUTED');
    assert.equal(api?.status, 'NOT_EXECUTED');
    const html = generateMasterReportHtml(model);
    for (const title of MASTER_SECTION_DEFS.map((row) => row.title)) {
      const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/&/g, '&amp;');
      assert.match(html, new RegExp(escaped));
    }
    assert.doesNotMatch(html, /defect-free website/i);
  });

  it('names a NOT_RUN stage and why it produced no results, in its section and the release assessment', () => {
    const folder = tmpDir('not-run');
    const reportsRoot = tmpDir('not-run-reports');
    fs.mkdirSync(path.join(reportsRoot, 'orchestrator'), { recursive: true });
    const reason = 'ENV_ISSUE — stage timed out after 90 minute(s) (5400000ms); its process tree was stopped and no results were produced. Recorded NOT_RUN, not a product FAIL.';
    fs.writeFileSync(
      path.join(reportsRoot, 'orchestrator', 'summary.json'),
      JSON.stringify({ stages: [{ key: 'responsive', name: 'Responsive', status: 'NOT_RUN', exitCode: null, reason }] }),
      'utf8'
    );
    const model = buildMasterReportModel({ identity: identity(folder), folderPath: folder, reportsRoot });

    const responsive = model.sections.find((row) => row.id === 'responsive-testing');
    assert.equal(responsive?.status, 'NOT_RUN');
    assert.notEqual(responsive?.displayStatus, 'FAIL');
    assert.ok(responsive?.paragraphs.includes('NOT RUN (ENV_ISSUE)'));
    assert.ok(responsive?.paragraphs.some((line) => line.startsWith('Responsive produced no results: ENV_ISSUE — stage timed out after 90 minute(s)')));

    const assessment = model.sections.find((row) => row.id === 'release-quality-assessment');
    assert.ok(assessment?.paragraphs.some((line) => line.startsWith('Responsive produced no results: ENV_ISSUE')));
  });

  it('renders AUTHENTICATION after discovery with eighteen subsections and redacts secrets', () => {
    const folder = tmpDir('auth');
    const reportsRoot = tmpDir('auth-reports');
    fs.mkdirSync(path.join(reportsRoot, 'discovery'), { recursive: true });
    fs.mkdirSync(path.join(reportsRoot, 'coverage'), { recursive: true });
    fs.writeFileSync(
      path.join(reportsRoot, 'discovery', 'authentication-orchestration.json'),
      JSON.stringify({
        generatedAt: '2026-10-09T00:00:00.000Z',
        seedUrl: 'https://example.test/login.html',
        lifecycle: [],
        caseId: 'AUTHENTICATED',
        caseLabel: 'Case 2 — Authentication detected + credentials available',
        authenticationRequired: true,
        credentialsSource: 'env',
        loginAttempted: true,
        loginSucceeded: true,
        verificationStatus: 'AUTHENTICATED',
        protectedTesting: { status: 'ENABLED', reason: 'Authenticated discovery merged.' },
        publicTestingContinues: true,
        reauthenticateOnExpire: true,
        authReason: null,
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(reportsRoot, 'coverage', 'authentication-coverage.json'),
      JSON.stringify({
        generatedAt: '2026-10-09T00:00:00.000Z',
        seedUrl: 'https://example.test/',
        authenticationRequired: true,
        protectedRoutes: { discovered: 4, tested: 3, passed: 3, failed: 0, blocked: 1, unknown: 0, untested: 0 },
        protectedUi: { discovered: 0, tested: 0, passed: 0, failed: 0, blocked: 0, unknown: 0, untested: 0 },
        checkpoints: [{ id: 'AUTHENTICATION_DETECTION', label: 'Authentication detection', status: 'PASS', reason: 'Observed.' }],
        headline: [],
        hasResidualGaps: true,
        claimsCompleteAuthenticationCoverage: false,
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(reportsRoot, 'discovery', 'discovery.json'),
      JSON.stringify({
        seedUrl: 'https://example.test/',
        pages: [],
        auth: {
          attempted: true,
          succeeded: true,
          reason: 'password=supersecret token=abc',
          loginPageUrl: 'https://user:pass@example.test/login.html',
        },
        authenticationDiscovery: [{ pageType: 'LOGIN_PAGE', url: 'https://example.test/login.html' }],
      }),
      'utf8'
    );

    const model = buildMasterReportModel({
      identity: identity(folder),
      folderPath: folder,
      reportsRoot,
    });
    const defs = MASTER_SECTION_DEFS.map((row) => row.id);
    assert.equal(defs.indexOf('authentication'), defs.indexOf('application-discovery') + 1);
    const auth = model.sections.find((row) => row.id === 'authentication');
    assert.equal(auth?.dataAvailable, true);
    assert.equal(auth?.subsections?.length, 18);
    assert.equal(auth?.fields.find((row) => row.label === 'Authentication Required')?.value, 'YES');
    assert.equal(auth?.fields.find((row) => row.label === 'Authentication Status')?.value, 'AUTHENTICATED');
    assert.equal(auth?.fields.find((row) => row.label === 'Login Verification')?.value, 'PASS');
    const html = generateMasterReportHtml(model);
    assert.match(html, /AUTHENTICATION/);
    assert.match(html, /1\. Authentication Required/);
    assert.match(html, /18\. Authentication Coverage/);
    assert.doesNotMatch(html, /supersecret/);
    assert.doesNotMatch(html, /\buser:pass@/);
  });

  it('embeds real module findings when artifacts exist', () => {
    const folder = tmpDir('real');
    const reportsRoot = tmpDir('real-reports');
    fs.mkdirSync(path.join(reportsRoot, 'security'), { recursive: true });
    fs.mkdirSync(path.join(reportsRoot, 'coverage'), { recursive: true });
    fs.writeFileSync(
      path.join(reportsRoot, 'security', 'summary.json'),
      JSON.stringify({
        passed: false,
        failCount: 1,
        passCount: 0,
        findings: [
          {
            status: 'FAIL',
            rule: 'content-security-policy',
            severity: 'medium',
            page: 'https://example.test/',
            expected: 'content-security-policy',
            actual: 'absent',
          },
        ],
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(reportsRoot, 'coverage', 'coverage.json'),
      JSON.stringify({
        totals: {
          testableItems: 2,
          testedItems: 1,
          testedCount: 0,
          failedCount: 1,
          blockedCount: 0,
          uncoveredItems: 1,
          itemCoveragePercent: 50,
          complete: false,
          passedExecutions: 0,
          failedExecutions: 1,
          skippedExecutions: 0,
          byStatus: {
            TESTED: 0,
            FAILED: 1,
            BLOCKED: 0,
            SKIPPED: 0,
            'NOT APPLICABLE': 0,
            UNTESTABLE: 0,
            UNCOVERED: 1,
          },
        },
        dimensions: [],
        records: [
          {
            id: 'PAGE-0001',
            page: '/',
            element: 'home',
            type: 'page',
            status: 'FAILED',
            reason: 'recorded failure',
            recommendedTest: 'page-load',
          },
        ],
        riskAreas: [{ id: 'failed-security', title: 'security executed and FAILED', severity: 'high', category: 'failed', reason: 'documented', itemIds: ['SEC'], itemCount: 1 }],
      }),
      'utf8'
    );

    const model = buildMasterReportModel({
      identity: identity(folder),
      folderPath: folder,
      reportsRoot,
    });
    const security = model.sections.find((row) => row.id === 'security-qa');
    const exec = model.sections.find((row) => row.id === 'qa-execution-information');
    assert.equal(security?.dataAvailable, true);
    assert.equal(security?.status, 'FAIL');
    assert.ok(security?.tables.some((table) => table.rows.some((row) => row.includes('content-security-policy'))));
    assert.equal(exec?.fields.find((row) => row.label === 'Project name')?.value, 'QA Automation');
    const html = generateMasterReportHtml(model);
    assert.match(html, /content-security-policy/);
    assert.match(html, /PAGE-0001/);
    assert.match(html, /RELEASE QUALITY ASSESSMENT/);
    assert.match(html, /KEY FINDINGS/);
    assert.match(html, /RECOMMENDED ACTIONS/);
    assert.doesNotMatch(html, /FINAL QA VERDICT/);
    const executive = model.sections.find((row) => row.id === 'executive-summary');
    const matrix = model.sections.find((row) => row.id === 'final-coverage-matrix');
    const assessment = model.sections.find((row) => row.id === 'release-quality-assessment');
    assert.equal(executive?.fields.find((row) => row.label === 'Total Tests')?.value, String(model.summary.kpis.totalTests));
    assert.equal(matrix?.fields.find((row) => row.label === 'Total Tests')?.value, String(model.summary.kpis.totalTests));
    assert.equal(assessment?.fields.find((row) => row.label === 'Failed')?.value, 'NOT_AVAILABLE');
    assert.equal(model.summary.kpis.canonicalAvailable, false);
    assert.equal(model.summary.kpis.passed, null);
    assert.equal(model.summary.kpis.failed, null);
    assert.equal(model.summary.kpis.notTested, 1);
    assert.ok(model.summary.defects.some((row) => row.id === 'PAGE-0001' || row.description.includes('recorded failure') || row.id === 'failed-security'));
    assert.ok(model.summary.recommendedActions.every((row) => row.defectOrTestId && row.whatFailed && row.fix));
  });

  it('writes MASTER-QA-REPORT files into the history folder after archiveToHistory', () => {
    const historyRoot = tmpDir('hist');
    const reportsRoot = tmpDir('reports');
    fs.mkdirSync(path.join(reportsRoot, 'seo'), { recursive: true });
    fs.writeFileSync(
      path.join(reportsRoot, 'seo', 'summary.json'),
      JSON.stringify({
        passed: false,
        failCount: 1,
        findings: [{ id: 'SEO-0004', rule: 'robots-txt', severity: 'medium', status: 'FAIL', detail: 'robots.txt returned 404.' }],
      }),
      'utf8'
    );
    const folderPath = path.join(historyRoot, 'QA-Automation_2026-09-18_17-59-36_PKT');
    fs.mkdirSync(folderPath, { recursive: true });
    archiveToHistory({
      identity: identity(folderPath),
      reportsRoot,
      overallStatus: 'FAIL',
      env: { NODE_ENV: 'test' },
    });
    const result = generateMasterQaReport({
      identity: identity(folderPath),
      folderPath,
      reportsRoot,
      preferHistoryModules: true,
    });
    assert.equal(path.basename(result.htmlPath), MASTER_QA_REPORT_HTML);
    assert.equal(path.basename(result.jsonPath), MASTER_QA_REPORT_JSON);
    assert.equal(fs.existsSync(result.htmlPath), true);
    assert.equal(fs.existsSync(result.jsonPath), true);
    const html = fs.readFileSync(result.htmlPath, 'utf8');
    assert.match(html, /SEO QA/);
    assert.match(html, /SEO-0004|robots\.txt returned 404/);
    const parsed = JSON.parse(fs.readFileSync(result.jsonPath, 'utf8')) as {
      sections: Array<{ title: string }>;
      summary: { kpis: { failed: number | null } };
    };
    assert.equal(parsed.sections.length, 33);
    assert.ok(parsed.sections.some((row) => row.title === 'RELEASE QUALITY ASSESSMENT'));
    assert.ok(!parsed.sections.some((row) => row.title === 'FINAL QA VERDICT'));
  });

  it('renders website intelligence before detailed results and does not treat planned modules as tested', () => {
    const folder = tmpDir('intel');
    const reportsRoot = tmpDir('intel-reports');
    fs.mkdirSync(path.join(reportsRoot, 'intelligence'), { recursive: true });
    fs.mkdirSync(path.join(reportsRoot, 'discovery'), { recursive: true });
    fs.mkdirSync(path.join(reportsRoot, 'orchestrator'), { recursive: true });
    fs.writeFileSync(
      path.join(reportsRoot, 'intelligence', 'site-classification.json'),
      JSON.stringify({
        schema: 'website-classification/v1',
        version: 1,
        generatedAt: '2026-10-09T21:00:00.000Z',
        seedUrl: 'https://example.test/',
        method: 'deterministic-rules',
        aiUsed: false,
        aiStatus: 'NOT_TESTED',
        primaryType: 'UNKNOWN',
        secondaryTypes: [],
        confidence: 0,
        confidenceBand: 'none',
        alternatives: [],
        features: [
          {
            id: 'login-absent',
            feature: 'login_form',
            status: 'NOT_FOUND',
            detail: 'No login form password=should-not-leak',
            sources: [],
          },
        ],
        uncertainty: ['Conservative baseline only'],
        limitations: [],
        completeness: 'PARTIAL',
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(reportsRoot, 'intelligence', 'execution-plan.json'),
      JSON.stringify({
        schema: 'qa-strategy-plan/v1',
        version: 1,
        generatedAt: '2026-10-09T21:00:00.000Z',
        classification: {
          primaryType: 'UNKNOWN',
          secondaryTypes: [],
          confidence: 0,
          confidenceBand: 'none',
          completeness: 'PARTIAL',
        },
        selected: [
          {
            id: 'functional-ui',
            purpose: 'ui',
            kind: 'baseline',
            decision: 'SELECTED',
            reason: 'Baseline',
            evidenceRefs: ['classification:UNKNOWN'],
            prerequisites: [],
            npmScript: 'npm run test:ui',
            stageKey: 'e2e',
            riskLevel: 'low',
            safety: 'read-only',
            outputContract: 'out',
            implemented: true,
          },
        ],
        notApplicable: [
          {
            id: 'cart',
            purpose: 'cart',
            kind: 'conditional',
            decision: 'NOT_APPLICABLE',
            reason: 'No cart evidence',
            evidenceRefs: ['cart-absent'],
            prerequisites: [],
            npmScript: null,
            stageKey: null,
            riskLevel: 'medium',
            safety: 'read-only',
            outputContract: 'none',
            implemented: false,
          },
        ],
        notTested: [],
        blocked: [
          {
            id: 'performance-heavy',
            purpose: 'heavy',
            kind: 'conditional',
            decision: 'BLOCKED',
            reason: 'Heavy JMeter is not authorized',
            evidenceRefs: ['classification:UNKNOWN'],
            prerequisites: [],
            npmScript: null,
            stageKey: 'performance',
            riskLevel: 'high',
            safety: 'authorize-heavy',
            outputContract: 'jmeter',
            implemented: true,
          },
        ],
        requiresConfiguration: [],
        decisions: [
          {
            id: 'functional-ui',
            purpose: 'ui',
            kind: 'baseline',
            decision: 'SELECTED',
            reason: 'Baseline',
            evidenceRefs: ['classification:UNKNOWN'],
            prerequisites: [],
            npmScript: 'npm run test:ui',
            stageKey: 'e2e',
            riskLevel: 'low',
            safety: 'read-only',
            outputContract: 'out',
            implemented: true,
          },
          {
            id: 'cart',
            purpose: 'cart',
            kind: 'conditional',
            decision: 'NOT_APPLICABLE',
            reason: 'No cart evidence',
            evidenceRefs: ['cart-absent'],
            prerequisites: [],
            npmScript: null,
            stageKey: null,
            riskLevel: 'medium',
            safety: 'read-only',
            outputContract: 'none',
            implemented: false,
          },
          {
            id: 'performance-heavy',
            purpose: 'heavy',
            kind: 'conditional',
            decision: 'BLOCKED',
            reason: 'Heavy JMeter is not authorized',
            evidenceRefs: ['classification:UNKNOWN'],
            prerequisites: [],
            npmScript: null,
            stageKey: 'performance',
            riskLevel: 'high',
            safety: 'authorize-heavy',
            outputContract: 'jmeter',
            implemented: true,
          },
        ],
        executionOrder: ['functional-ui'],
        safetyRestrictions: [],
        unresolvedUncertainties: [],
        note: 'Decisions are not test results.',
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(reportsRoot, 'orchestrator', 'summary.json'),
      JSON.stringify({
        stages: [{ key: 'e2e', name: 'Playwright UI/E2E', status: 'NOT_EXECUTED', reason: 'not run in this fixture' }],
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(reportsRoot, 'discovery', 'discovery.json'),
      JSON.stringify({ seedUrl: 'https://example.test/', pages: [{ url: 'https://example.test/', title: 'Home' }] }),
      'utf8'
    );

    const model = buildMasterReportModel({
      identity: identity(folder),
      folderPath: folder,
      reportsRoot,
    });
    const intel = model.sections.find((row) => row.id === 'website-intelligence');
    assert.equal(intel?.dataAvailable, true);
    assert.equal(intel?.subsections?.length, 15);
    assert.equal(intel?.subsections?.[0]?.title, 'Website Overview');
    assert.equal(intel?.subsections?.[14]?.title, 'Final QA Verdict');
    const results = intel?.subsections?.find((row) => row.id === 'module-results');
    const executed = intel?.subsections?.find((row) => row.id === 'actual-executed-modules');
    const resultRow = results?.tables[0]?.rows.find((row) => row[0] === 'functional-ui');
    assert.deepEqual(resultRow?.slice(1), ['SELECTED', 'yes', 'no', 'NOT_TESTED', 'e2e']);
    assert.equal(executed?.tables[0]?.rows.length, 0);
    const html = generateMasterReportHtml(model);
    assert.match(html, /WEBSITE CLASSIFICATION &amp; QA STRATEGY|WEBSITE CLASSIFICATION & QA STRATEGY/);
    assert.match(html, /1\. Website Overview/);
    assert.match(html, /15\. Final QA Verdict/);
    assert.match(html, /Selected-in-plan is not a test result|SELECTED means planned/i);
    assert.doesNotMatch(html, /should-not-leak/);
    const selected = intel?.subsections?.find((row) => row.id === 'selected-qa-modules');
    const skipped = intel?.subsections?.find((row) => row.id === 'skipped-modules');
    const blocked = intel?.subsections?.find((row) => row.id === 'blocked-modules');
    assert.equal(selected?.tables[0]?.caption, 'Selected QA modules (planned, not executed)');
    assert.equal(skipped?.tables[0]?.caption, 'Skipped modules and reasons');
    assert.equal(blocked?.tables[0]?.caption, 'Blocked modules and reasons');
    assert.notEqual(selected?.tables[0]?.caption, selected?.tables[0]?.emptyReason);
    assert.ok((selected?.tables[0]?.rows.length ?? 0) > 0);
  });
});
