import { loadConfig } from '../lib/load-config';
import { stagePhaseForKey } from '../lib/stage-timeline';
import type { TestsConfig } from '../types';
import {
  orchestratorPhaseForStageKey,
  selectedOptInEngineDefs,
  type OrchestratorPhaseName,
} from './phases';
import { timeoutMsForStageKey } from './stage-timeouts';
import { planSkipReasonForStage } from '../intelligence/orchestrator-bridge';
import type { OrchestratorContext, StageDefinition } from './types';

/**
 * qa:all child-process stages. The 20 named contract steps appear in order;
 * extra existing stages (dependencies, intelligence, content, workflows, collect) still run.
 * Steps 11–12 are one command (`run-performance.ts`, no --authorize-heavy).
 * Opt-in engines (tests.*.enabled) are appended into EXECUTE when selected.
 *
 * Post-EXECUTE order follows the 11-phase flow:
 * NORMALIZE (collect) → COVERAGE → FAILURE ANALYSIS → RETEST → REPORT.
 * After intelligence writes execution-plan.json, execute-stage skip() consults
 * that plan. Classification is relevant only; capabilities, prerequisites, and
 * safety decide what runs. Safety, coverage, and reporting stages are never plan-skipped.
 */
function withPlanSkip(
  key: string,
  existing?: (ctx: OrchestratorContext) => string | null
): (ctx: OrchestratorContext) => string | null {
  return (ctx) => {
    const configSkip = existing?.(ctx) ?? null;
    if (configSkip) return configSkip;
    if (!ctx.intelligenceEnabled) return null;
    return planSkipReasonForStage(key);
  };
}

export function buildStages(options?: { tests?: TestsConfig }): StageDefinition[] {
  const tests = options?.tests ?? loadConfig().tests;
  const optIns = selectedOptInEngineDefs(tests);

  const stages: Array<Omit<StageDefinition, 'phase' | 'orchestratorPhase'>> = [
    { id: 1, key: 'preflight', name: 'Preflight / environment', script: 'scripts/preflight.ts' },
    {
      id: 2,
      key: 'dependencies',
      name: 'Dependency & secrets QA',
      script: 'scripts/run-dependencies.ts',
      skip: (ctx) => (ctx.dependenciesEnabled ? null : 'dependencies.enabled is false'),
    },
    {
      id: 3,
      key: 'discovery',
      name: 'Discovery',
      script: 'scripts/discover.ts',
      skip: (ctx) => (ctx.discoveryEnabled ? null : 'discovery.enabled is false'),
    },
    {
      id: 4,
      key: 'inventory',
      name: 'Inventory generation',
      script: 'scripts/orchestrator/generate-inventory.ts',
      skip: (ctx) => (ctx.discoveryEnabled ? null : 'discovery.enabled is false'),
    },
    {
      id: 5,
      key: 'intelligence',
      name: 'Website intelligence (audit → classify → strategy)',
      script: 'scripts/run-intelligence.ts',
      skip: (ctx) => {
        if (!ctx.discoveryEnabled) return 'discovery.enabled is false';
        if (!ctx.intelligenceEnabled) return 'intelligence.enabled is false';
        return null;
      },
    },
    {
      id: 6,
      key: 'coverage-planning',
      name: 'Coverage planning',
      script: 'scripts/planning/write-planned-checks.ts',
      skip: (ctx) => (ctx.discoveryEnabled ? null : 'discovery.enabled is false'),
    },
    {
      id: 7,
      key: 'e2e',
      name: 'Playwright UI/E2E',
      script: 'scripts/run-playwright-e2e.ts',
      skip: withPlanSkip('e2e', (ctx) => (ctx.playwrightEnabled ? null : 'playwright.enabled is false')),
    },
    {
      id: 8,
      key: 'visual',
      name: 'Visual testing',
      script: 'scripts/run-visual.ts',
      skip: withPlanSkip('visual', (ctx) => (ctx.playwrightEnabled ? null : 'playwright.enabled is false')),
    },
    {
      id: 9,
      key: 'responsive',
      name: 'Responsive testing',
      script: 'scripts/run-responsive.ts',
      skip: withPlanSkip('responsive', (ctx) => (ctx.playwrightEnabled ? null : 'playwright.enabled is false')),
    },
    {
      id: 10,
      key: 'cross-browser',
      name: 'Cross-browser testing',
      script: 'scripts/run-cross-browser.ts',
      skip: withPlanSkip('cross-browser', (ctx) => (ctx.playwrightEnabled ? null : 'playwright.enabled is false')),
    },
    {
      id: 11,
      key: 'accessibility',
      name: 'Accessibility testing',
      script: 'scripts/run-accessibility.ts',
      skip: withPlanSkip('accessibility', (ctx) => (ctx.playwrightEnabled ? null : 'playwright.enabled is false')),
    },
    {
      id: 12,
      key: 'api',
      name: 'Postman API',
      script: 'scripts/run-api.ts',
      skip: withPlanSkip('api', (ctx) => (ctx.postmanEnabled ? null : 'postman.enabled is false')),
    },
    {
      id: 13,
      key: 'performance',
      name: 'UI performance + JMeter smoke (liveness only)',
      script: 'scripts/run-performance.ts',
      skip: withPlanSkip('performance', (ctx) =>
        ctx.jmeterEnabled || ctx.playwrightEnabled
          ? null
          : 'jmeter.enabled and playwright.enabled are false'
      ),
    },
    {
      id: 14,
      key: 'security',
      name: 'Security QA',
      script: 'scripts/run-security.ts',
      skip: withPlanSkip('security', (ctx) => (ctx.securityEnabled ? null : 'security.enabled is false')),
      // Page-fetch based, no browser/JVM resource — safe to run alongside seo/content.
      parallelGroup: 'page-scan',
    },
    {
      id: 15,
      key: 'seo',
      name: 'SEO QA',
      script: 'scripts/run-seo.ts',
      skip: withPlanSkip('seo', (ctx) => (ctx.seoEnabled ? null : 'seo.enabled is false')),
      parallelGroup: 'page-scan',
    },
    {
      id: 16,
      key: 'content',
      name: 'Content QA',
      script: 'scripts/run-content.ts',
      skip: withPlanSkip('content', (ctx) => (ctx.contentEnabled ? null : 'content.enabled is false')),
      parallelGroup: 'page-scan',
    },
    {
      id: 17,
      key: 'console-network',
      name: 'Console errors and failed requests',
      script: 'scripts/run-console-network.ts',
      // Launches Chromium per page, so it stays out of the fetch-only page-scan group.
      skip: (ctx) => (ctx.consoleNetworkEnabled ? null : 'consoleNetwork.enabled is false'),
    },
    {
      id: 18,
      key: 'workflows',
      name: 'Combined UI+API workflows',
      script: 'scripts/run-workflows.ts',
      skip: withPlanSkip('workflows', (ctx) => (ctx.playwrightEnabled ? null : 'playwright.enabled is false')),
    },
  ];

  let nextId = 19;
  for (const optIn of optIns) {
    stages.push({
      id: nextId,
      key: optIn.key,
      name: optIn.name,
      script: optIn.script,
    });
    nextId += 1;
  }

  stages.push(
    { id: nextId, key: 'collect', name: 'Result collection', script: null },
    { id: nextId + 1, key: 'coverage', name: 'Coverage analysis', script: 'scripts/coverage.ts' },
    {
      id: nextId + 2,
      key: 'analyze',
      name: 'Failure analysis',
      script: 'scripts/analyze-failures.ts',
      skip: (ctx) => (ctx.failureAnalysisEnabled ? null : 'failureAnalysis.enabled is false'),
    },
    {
      id: nextId + 3,
      key: 'retest',
      name: 'Retesting where appropriate',
      script: 'scripts/retest.ts',
      args: ['--automation-only'],
      skip: (ctx) => (ctx.retestEnabled ? null : 'retest.enabled is false'),
    },
    {
      id: nextId + 4,
      key: 'allure',
      name: 'Allure report',
      script: 'scripts/reporting/generate-allure-report.ts',
      skip: (ctx) => (ctx.reportEnabled ? null : 'report.enabled is false'),
    },
    {
      id: nextId + 5,
      key: 'playwright-reports',
      name: 'Playwright reports',
      script: 'scripts/reporting/report-playwright.ts',
      skip: (ctx) => (ctx.reportEnabled ? null : 'report.enabled is false'),
    },
    {
      id: nextId + 6,
      key: 'report',
      name: 'Final QA summary',
      script: 'scripts/reporting/generate-final-report.ts',
      skip: (ctx) => (ctx.reportEnabled ? null : 'report.enabled is false'),
    }
  );

  return stages.map((stage) => ({
    ...stage,
    phase: stagePhaseForKey(stage.key),
    orchestratorPhase: orchestratorPhaseForStageKey(stage.key) as OrchestratorPhaseName,
    timeoutMs: stage.timeoutMs ?? timeoutMsForStageKey(stage.key),
  }));
}
