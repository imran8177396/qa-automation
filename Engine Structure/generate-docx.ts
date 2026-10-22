import path from 'path';
import { writeWordDocument } from '../npm-docs/generate-docx';
import type { DocsConfig, ParsedDocument } from '../npm-docs/types';

const outputPath = path.join(__dirname, 'Engine-Structure.docx');

const config: DocsConfig = {
  inputDir: __dirname,
  outputDir: __dirname,
  defaultInput: '03-flowcharts.md',
  document: {
    title: 'Engine Structure',
    author: 'QA Automation',
    font: 'Calibri',
    fontSize: 22,
    headingColor: '1F4E79',
    margins: { top: 720, right: 720, bottom: 720, left: 720 },
  },
};

const parsed: ParsedDocument = {
  meta: {
    title: 'Engine Structure — 27-stage pipeline and Website Intelligence Engine',
    author: 'QA Automation',
    date: '10 October 2026',
  },
  blocks: [
    { type: 'heading1', text: '1. Single document' },
    {
      type: 'paragraph',
      text: 'This is one document for the live qa:all child-stage pipeline and the Website Intelligence Engine. Source: scripts/run-all.ts, scripts/orchestrator/stages.ts, scripts/intelligence/. Mermaid diagrams are in Engine Structure/03-flowcharts.md.',
    },
    {
      type: 'paragraph',
      text: 'Single command: npm run qa:all -- --url "https://example.com"',
    },
    {
      type: 'paragraph',
      text: 'That command determines the website type, explains the classification, selects applicable modules, executes only permitted tests in order, and reports what was not tested and why. Intelligence PASS is not a website PASS. SELECTED means planned, not executed.',
    },
    {
      type: 'table',
      headers: ['Label', 'Actual count in code'],
      rows: [
        ['Child-stage pipeline (current qa.config.json)', '27 stages (24 always-present + smoke + regression + localization)'],
        ['“26-stage” comment in run-all.ts', 'Stale. Live buildStages() is 27'],
        ['Master QA report numbered sections', '26 sections + appendices A–F (report outline, not spawn stages)'],
        ['Named contract steps', '20 names; performance listed twice as one child'],
        ['Orchestrator phases', '11'],
        ['Intelligence', 'Stage 5, PLAN. Extra stage, not contract step 21'],
      ],
    },

    { type: 'heading1', text: '2. Combined flow' },
    {
      type: 'paragraph',
      text: 'Start → stages 1–3 DISCOVER → 4 INVENTORY → 5 intelligence + 6 coverage-planning (PLAN) → 7–20 EXECUTE (plan-aware) → 21 collect → 22 coverage → 23 analyze → 24 retest → 25–27 reports → MASTER-QA-REPORT (section 8 is intelligence) → PASS/FAIL/BLOCKED from evidence.',
    },

    { type: 'heading1', text: '3. Numbered 27-stage pipeline (live default)' },
    {
      type: 'paragraph',
      text: 'From buildStages() with current qa.config.json. Stages 18–20 are opt-in and present because smoke, regression, and localization are enabled. If those flags are false, the list is 24 children.',
    },
    {
      type: 'table',
      headers: ['#', 'Stage key', 'Phase', 'Script'],
      rows: [
        ['1', 'preflight', 'DISCOVER', 'scripts/preflight.ts'],
        ['2', 'dependencies', 'DISCOVER', 'scripts/run-dependencies.ts'],
        ['3', 'discovery', 'DISCOVER', 'scripts/discover.ts'],
        ['4', 'inventory', 'INVENTORY', 'scripts/orchestrator/generate-inventory.ts'],
        ['5', 'intelligence', 'PLAN', 'scripts/run-intelligence.ts'],
        ['6', 'coverage-planning', 'PLAN', 'scripts/planning/write-planned-checks.ts'],
        ['7', 'e2e', 'EXECUTE', 'scripts/run-playwright-e2e.ts'],
        ['8', 'visual', 'EXECUTE', 'scripts/run-visual.ts'],
        ['9', 'responsive', 'EXECUTE', 'scripts/run-responsive.ts'],
        ['10', 'cross-browser', 'EXECUTE', 'scripts/run-cross-browser.ts'],
        ['11', 'accessibility', 'EXECUTE', 'scripts/run-accessibility.ts'],
        ['12', 'api', 'EXECUTE', 'scripts/run-api.ts'],
        ['13', 'performance', 'EXECUTE', 'scripts/run-performance.ts (UI + JMeter liveness, one child)'],
        ['14', 'security', 'EXECUTE', 'scripts/run-security.ts'],
        ['15', 'seo', 'EXECUTE', 'scripts/run-seo.ts'],
        ['16', 'content', 'EXECUTE', 'scripts/run-content.ts'],
        ['17', 'workflows', 'EXECUTE', 'scripts/run-workflows.ts'],
        ['18', 'smoke', 'EXECUTE', 'scripts/testing/run-smoke-tests.ts (opt-in, enabled now)'],
        ['19', 'regression', 'EXECUTE', 'scripts/testing/run-regression.ts (opt-in, enabled now)'],
        ['20', 'localization', 'EXECUTE', 'scripts/testing/run-localization.ts (opt-in, enabled now)'],
        ['21', 'collect', 'NORMALIZE RESULTS', 'in-process'],
        ['22', 'coverage', 'COVERAGE', 'scripts/coverage.ts'],
        ['23', 'analyze', 'FAILURE ANALYSIS', 'scripts/analyze-failures.ts'],
        ['24', 'retest', 'RETEST', 'scripts/retest.ts --automation-only'],
        ['25', 'allure', 'REPORT', 'scripts/reporting/generate-allure-report.ts'],
        ['26', 'playwright-reports', 'REPORT', 'scripts/reporting/report-playwright.ts'],
        ['27', 'report', 'REPORT', 'scripts/reporting/generate-final-report.ts'],
      ],
    },
    {
      type: 'paragraph',
      text: 'After stage 5 writes reports/intelligence/execution-plan.json, execute stages 7–20 consult that plan. Unselected stages are BLOCKED or NOT_EXECUTED with a reason. Stages 1–6 and 21–27 are never plan-skipped.',
    },

    { type: 'heading1', text: '4. Website Intelligence Engine (stage 5)' },
    {
      type: 'paragraph',
      text: 'Sits after inventory and before coverage-planning. Reads discovery artifacts. Does not recrawl. Does not execute UI/API/SEO suites. A PASS here is not a website PASS.',
    },
    {
      type: 'bullet',
      items: [
        'Load artifacts (missing stay null)',
        'Audit completeness',
        'Classify page kinds',
        'Classify website type',
        'If merged discovery added OBSERVED capabilities: regenerate the plan',
        'Plan modules: relevant → applicable → runnable → permitted',
        'Validate plan; write reports/intelligence/*',
        'Stages 7–20 consult the plan; results come from stage evidence',
      ],
    },
    {
      type: 'paragraph',
      text: 'Decision rule: Website classification determines which tests are relevant; discovered capabilities determine which tests are applicable; prerequisites determine whether they can run; safety policies determine whether they are permitted; actual evidence determines the result.',
    },
    {
      type: 'bullet',
      items: [
        'Ecommerce type does not run payment tests without OBSERVED payment integration, a sandbox/safe plan, and authorization.',
        'Corporate type still keeps authentication and portal modules when a login form or dashboard is OBSERVED.',
        'SELECTED means planned. It is not tested and not PASS.',
      ],
    },
    {
      type: 'table',
      headers: ['Decision', 'Meaning'],
      rows: [
        ['SELECTED', 'Planned. Not executed. Not PASS.'],
        ['NOT_APPLICABLE', 'Evidence says the module does not apply.'],
        ['NOT_TESTED', 'Not run (no runner or uncertain evidence).'],
        ['BLOCKED', 'Safety or failed authorize prerequisite.'],
        ['REQUIRES_CONFIGURATION', 'Missing URL, API host, credentials, or documented workflows.'],
      ],
    },

    { type: 'heading1', text: '5. Discovery inside stage 3' },
    {
      type: 'bullet',
      items: [
        'Public discovery',
        'Auth detection',
        'No login OBSERVED: public inventory only',
        'Login OBSERVED, credentials missing: public testing continues; protected BLOCKED / REQUIRES_CONFIGURATION',
        'Login OBSERVED, credentials usable: login → verification → authenticated discovery → merge',
        'Then stage 4 inventory → stage 5 intelligence',
      ],
    },

    { type: 'heading1', text: '6. Eleven phases (same 27 stages grouped)' },
    {
      type: 'table',
      headers: ['Phase', 'Stages'],
      rows: [
        ['1 DISCOVER', '1–3 preflight, dependencies, discovery'],
        ['2 INVENTORY', '4 inventory'],
        ['3 PLAN', '5 intelligence, 6 coverage-planning'],
        ['4 SELECT ENABLED TEST ENGINES', 'Recorded selection; not a separate child'],
        ['5 EXECUTE', '7–20'],
        ['6 NORMALIZE RESULTS', '21 collect'],
        ['7 ASSERTIONS', 'Quality gate from collected results'],
        ['8 COVERAGE', '22 coverage'],
        ['9 FAILURE ANALYSIS', '23 analyze'],
        ['10 RETEST', '24 retest'],
        ['11 REPORT', '25–27 allure, playwright-reports, report'],
      ],
    },

    { type: 'heading1', text: '7. Master report 26 numbered sections (not spawn stages)' },
    {
      type: 'paragraph',
      text: 'These are MASTER-QA-REPORT chapters, not buildStages() children. Section 8 is Website classification and QA strategy (intelligence).',
    },
    {
      type: 'bullet',
      items: [
        '1–7 Executive summary through Coverage',
        '8 Website classification and QA strategy (intelligence)',
        '9–20 Domain results (UI, responsive, cross-browser, visual, a11y, API, correlation, performance, security, SEO, content, workflows)',
        '21–26 Defects, failure analysis, retest, recommendations, coverage matrix, release quality',
        'Then appendices A–F',
      ],
    },

    { type: 'heading1', text: '8. Capabilities inside existing stages' },
    {
      type: 'paragraph',
      text: 'These are not extra qa:all stages. Authentication runs inside discovery. Exploratory scenarios are written during coverage planning. ZAP runs at the end of the security stage and stays off until security.zap.enabled and authorized are true. Failure recovery is written by failure analysis and honored by retest. The effectiveness lab is an opt-in engine and stays off by default. The report phase writes MASTER-QA-REPORT.pdf beside the HTML.',
    },
    {
      type: 'bullet',
      items: [
        'Exploratory rows are not official item coverage.',
        'Recovery keeps the original FAIL. A later pass is RECOVERED_AFTER_FAILURE.',
        'ZAP baseline is passive. Active scan needs an explicit opt-in and an allowlisted host.',
        'Report tables wrap onto the next line when text does not fit. PDF tables longer than 40 rows are shortened; HTML and JSON keep every row.',
      ],
    },

    { type: 'heading1', text: '9. What this engine must not do' },
    {
      type: 'bullet',
      items: [
        'Invent pages, APIs, credentials, or results',
        'Treat skipped, blocked, or unknown as PASS',
        'Treat SELECTED as tested',
        'Run heavy JMeter or live payments without authorization',
        'Submit forms or click destructive controls in generated checks',
      ],
    },
  ],
};

writeWordDocument(parsed, config, outputPath)
  .then((filePath) => {
    console.log(`Wrote ${filePath}`);
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
