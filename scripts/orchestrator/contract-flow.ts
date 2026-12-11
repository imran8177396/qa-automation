/**
 * Part 19 contract: 20 named qa:all child-stage keys, in order.
 * Extra existing stages (dependencies, content, workflows, collect) still run
 * between these keys; they are not a rewrite of the pipeline.
 *
 * The stable 11-phase orchestrator flow (`phases.ts`) maps these stages into:
 * DISCOVER → INVENTORY → PLAN → SELECT ENABLED TEST ENGINES → EXECUTE →
 * NORMALIZE RESULTS → ASSERTIONS → COVERAGE → FAILURE ANALYSIS → RETEST → REPORT.
 *
 * Part 24 maps 31 conceptual Universal QA steps onto these stages
 * (`universal-qa-flow.ts`). Do not spawn 31 child processes.
 *
 * Steps 11–12 share one child process (`scripts/run-performance.ts`, liveness
 * only — never `--authorize-heavy`). The printed rollup splits UI vs JMeter.
 */
import { ORCHESTRATOR_PHASE_NAMES } from './phases';

export { ORCHESTRATOR_PHASE_NAMES };
export type { OrchestratorPhaseName } from './phases';

export interface ContractNamedStep {
  n: number;
  key: string;
  title: string;
}

export const CONTRACT_NAMED_STEPS: readonly ContractNamedStep[] = [
  { n: 1, key: 'preflight', title: 'Preflight' },
  { n: 2, key: 'discovery', title: 'Discovery' },
  { n: 3, key: 'inventory', title: 'Inventory' },
  { n: 4, key: 'coverage-planning', title: 'Coverage planning' },
  { n: 5, key: 'e2e', title: 'Playwright UI/E2E' },
  { n: 6, key: 'visual', title: 'Visual' },
  { n: 7, key: 'responsive', title: 'Responsive' },
  { n: 8, key: 'cross-browser', title: 'Cross-browser' },
  { n: 9, key: 'accessibility', title: 'Accessibility' },
  { n: 10, key: 'api', title: 'Postman API' },
  { n: 11, key: 'performance', title: 'UI performance' },
  { n: 12, key: 'performance', title: 'JMeter smoke' },
  { n: 13, key: 'security', title: 'Security' },
  { n: 14, key: 'seo', title: 'SEO/content' },
  { n: 15, key: 'coverage', title: 'Coverage' },
  { n: 16, key: 'analyze', title: 'Failure analysis' },
  { n: 17, key: 'retest', title: 'Retest where appropriate' },
  { n: 18, key: 'allure', title: 'Allure' },
  { n: 19, key: 'playwright-reports', title: 'Playwright reports' },
  { n: 20, key: 'report', title: 'Final QA summary' },
];

/** Unique stage keys in contract order (performance appears once). */
export const CONTRACT_STAGE_KEYS: readonly string[] = CONTRACT_NAMED_STEPS.map((step) => step.key).filter(
  (key, index, all) => all.indexOf(key) === index
);

export const REPORTING_STAGE_KEYS = ['allure', 'playwright-reports', 'report'] as const;

/**
 * Coverage / analyze / retest / reports — never silently omitted after --fail-fast.
 * Order matches orchestrator phases COVERAGE → FAILURE ANALYSIS → RETEST → REPORT.
 */
export const POST_EXECUTION_STAGE_KEYS = [
  'coverage',
  'analyze',
  'retest',
  ...REPORTING_STAGE_KEYS,
] as const;

/** Collect + post-execution — qa:all always runs these even after --fail-fast or execution FAIL. */
export const PIPELINE_TAIL_STAGE_KEYS = ['collect', ...POST_EXECUTION_STAGE_KEYS] as const;

export function isPipelineTailStageKey(key: string): boolean {
  return (PIPELINE_TAIL_STAGE_KEYS as readonly string[]).includes(key);
}

export function contractKeysInOrder(stageKeys: string[]): { ok: boolean; violations: string[] } {
  const violations: string[] = [];
  let lastIndex = -1;
  for (const key of CONTRACT_STAGE_KEYS) {
    const index = stageKeys.indexOf(key);
    if (index < 0) {
      violations.push(`Missing contract stage: ${key}`);
      continue;
    }
    if (index <= lastIndex) {
      violations.push(`Contract stage ${key} is out of order`);
    }
    lastIndex = index;
  }
  return { ok: violations.length === 0, violations };
}
