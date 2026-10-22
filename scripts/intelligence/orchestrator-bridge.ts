import fs from 'fs';
import { readJsonIfExists } from '../discovery/write-json';
import { PATHS } from '../lib/paths';
import type { StageStatus } from '../orchestrator/types';
import { QA_DECISION_POLICY, isTypeOnlyDestructiveSelection } from './decision-policy';
import { QA_MODULE_REGISTRY } from './module-registry';
import { QA_STRATEGY_PLAN_SCHEMA, type ModuleDecision, type ModulePlanDecision, type QaStrategyPlan } from './plan-execution-types';

/** Stages the planner may hold back. Baseline safety / coverage / reporting always run. */
export const PLAN_GATED_STAGE_KEYS = [
  'e2e',
  'visual',
  'responsive',
  'cross-browser',
  'accessibility',
  'api',
  'performance',
  'security',
  'seo',
  'content',
  'workflows',
] as const;

export const NEVER_PLAN_SKIP_STAGE_KEYS = new Set([
  'preflight',
  'dependencies',
  'discovery',
  'inventory',
  'intelligence',
  'coverage-planning',
  'collect',
  'coverage',
  'analyze',
  'retest',
  'allure',
  'playwright-reports',
  'report',
]);

export interface PlanStageSkip {
  stageKey: string;
  status: Extract<StageStatus, 'BLOCKED' | 'REQUIRES_CONFIGURATION' | 'NOT_EXECUTED'>;
  reason: string;
  moduleIds: string[];
  decisions: ModuleDecision[];
}

export interface PlanValidation {
  generatedAt: string;
  planPresent: boolean;
  classificationUpdated: boolean;
  selectedStageKeys: string[];
  skippedStages: PlanStageSkip[];
  blockedPrerequisiteStages: PlanStageSkip[];
  note: string;
}

/** Leftover or partial JSON must never throw inside StageDefinition.skip(). */
export function isUsableExecutionPlan(plan: unknown): plan is QaStrategyPlan {
  if (!plan || typeof plan !== 'object') return false;
  const row = plan as Partial<QaStrategyPlan>;
  return row.schema === QA_STRATEGY_PLAN_SCHEMA && Array.isArray(row.decisions);
}

export function readExecutionPlan(filePath: string = PATHS.executionPlanFile): QaStrategyPlan | null {
  const plan = readJsonIfExists<QaStrategyPlan>(filePath);
  return isUsableExecutionPlan(plan) ? plan : null;
}

/**
 * Remove a leftover plan so execute stages stay compatible (missing plan → run).
 * Does not invent a replacement plan. Classification artifacts are left in place.
 */
export function discardUntrustedExecutionPlan(filePath: string = PATHS.executionPlanFile): boolean {
  if (!fs.existsSync(filePath)) return false;
  fs.unlinkSync(filePath);
  return true;
}

export function isPlanFromCurrentExecution(
  plan: QaStrategyPlan | null,
  startedAtRaw: string | undefined = process.env.QA_EXECUTION_STARTED_AT
): boolean {
  if (!isUsableExecutionPlan(plan) || !plan.generatedAt) return false;
  const startedAt = Date.parse(startedAtRaw ?? '');
  const planAt = Date.parse(plan.generatedAt);
  if (!Number.isFinite(startedAt) || !Number.isFinite(planAt)) return false;
  return planAt >= startedAt - 2000;
}

/** Keep a plan written in this run; discard a previous-run leftover. */
export function discardLeftoverExecutionPlan(
  startedAtRaw: string | undefined = process.env.QA_EXECUTION_STARTED_AT,
  filePath: string = PATHS.executionPlanFile
): boolean {
  const plan = readExecutionPlan(filePath);
  if (isPlanFromCurrentExecution(plan, startedAtRaw)) return false;
  return discardUntrustedExecutionPlan(filePath);
}

export function modulesForStage(stageKey: string): string[] {
  return QA_MODULE_REGISTRY.filter((row) => row.stageKey === stageKey).map((row) => row.id);
}

function decisionFor(plan: QaStrategyPlan, moduleId: string): ModulePlanDecision | undefined {
  return plan.decisions.find((row) => row.id === moduleId);
}

/**
 * Returns a skip when every mapped module is unselected.
 * One SELECTED module is enough to run the stage once (hybrid union, no duplicate spawn).
 * Missing plan → run (command compatibility). Never-skip stages → run.
 */
export function resolveStagePlanSkip(
  stageKey: string,
  plan: QaStrategyPlan | null = readExecutionPlan()
): PlanStageSkip | null {
  if (NEVER_PLAN_SKIP_STAGE_KEYS.has(stageKey)) return null;
  if (!isUsableExecutionPlan(plan)) return null;

  const moduleIds = modulesForStage(stageKey);
  if (moduleIds.length === 0) return null;

  const rows = moduleIds.map((id) => decisionFor(plan, id)).filter((row): row is ModulePlanDecision => Boolean(row));
  if (rows.length === 0) return null;
  if (rows.some((row) => row.decision === 'SELECTED')) return null;

  const blocked = rows.filter((row) => row.decision === 'BLOCKED' || row.decision === 'REQUIRES_CONFIGURATION');
  const notApplicable = rows.filter((row) => row.decision === 'NOT_APPLICABLE');
  const representative = blocked[0] ?? notApplicable[0] ?? rows[0];
  const status: PlanStageSkip['status'] = blocked.length > 0 ? 'BLOCKED' : 'NOT_EXECUTED';

  const evidence = [...new Set(rows.flatMap((row) => row.evidenceRefs))].join(', ');
  const prefix = status === 'BLOCKED' ? 'BLOCKED' : representative.decision;

  return {
    stageKey,
    status,
    reason: `${prefix} — ${representative.reason} Evidence: ${evidence || 'classification'}. Modules: ${moduleIds.join(', ')}.`,
    moduleIds,
    decisions: rows.map((row) => row.decision),
  };
}

/** String for existing StageDefinition.skip — skippedResult infers BLOCKED from the prefix. */
export function planSkipReasonForStage(stageKey: string, plan?: QaStrategyPlan | null): string | null {
  try {
    const resolved = plan === undefined ? resolveStagePlanSkip(stageKey) : resolveStagePlanSkip(stageKey, plan);
    return resolved?.reason ?? null;
  } catch {
    return null;
  }
}

export function validatePlanForExecution(input: {
  plan: QaStrategyPlan | null;
  classificationUpdated?: boolean;
  now?: string;
}): PlanValidation {
  const generatedAt = input.now ?? new Date().toISOString();
  const skippedStages: PlanStageSkip[] = [];
  const selectedStageKeys: string[] = [];

  for (const key of PLAN_GATED_STAGE_KEYS) {
    const skip = resolveStagePlanSkip(key, input.plan);
    if (skip) skippedStages.push(skip);
    else selectedStageKeys.push(key);
  }

  const blockedPrerequisiteStages = skippedStages.filter(
    (row) => row.status === 'BLOCKED' || row.status === 'REQUIRES_CONFIGURATION'
  );
  const violations = decisionPolicyViolations(input.plan);

  return {
    generatedAt,
    planPresent: Boolean(input.plan),
    classificationUpdated: Boolean(input.classificationUpdated),
    selectedStageKeys,
    skippedStages,
    blockedPrerequisiteStages,
    note: `${QA_DECISION_POLICY} Unselected stages are not silent skips. This is not a test result.${
      violations.length > 0 ? ` Policy violations: ${violations.join('; ')}.` : ''
    }`,
  };
}

/** Type-only SELECTED destructive modules are a planner bug — orchestrator must not treat them as runnable. */
export function decisionPolicyViolations(plan: QaStrategyPlan | null): string[] {
  if (!isUsableExecutionPlan(plan)) return [];
  return plan.decisions
    .filter((row) =>
      isTypeOnlyDestructiveSelection({
        safety: row.safety,
        decision: row.decision,
        observedRequiredFeatures: row.evidenceRefs.filter((ref) => !ref.startsWith('classification:')).length,
      })
    )
    .map((row) => `${row.id}: SELECTED destructive module from classification alone`);
}

