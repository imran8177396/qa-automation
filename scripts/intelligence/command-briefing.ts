import { QA_DECISION_POLICY } from './decision-policy';
import type { QaStrategyPlan } from './plan-execution-types';
import { observedFeatureNames, type SiteClassification } from './site-classification-types';

export const QA_ALL_SINGLE_COMMAND = 'npm run qa:all -- --url "<url>"';

export const QA_ALL_COMMAND_CONTRACT =
  'Determine the website type from discovery evidence; explain the classification; select applicable modules from capabilities, prerequisites, and safety; execute only permitted tests in declared order; report what was not tested and why.';

export function formatQaAllCommandContract(): string {
  return [
    `Single command: ${QA_ALL_SINGLE_COMMAND}`,
    QA_DECISION_POLICY,
    QA_ALL_COMMAND_CONTRACT,
    'Intelligence PASS is not a website PASS. SELECTED means planned, not executed.',
  ].join('\n');
}

function usableClassification(value: SiteClassification | null | undefined): SiteClassification | null {
  if (!value || typeof value !== 'object' || typeof value.primaryType !== 'string') return null;
  return {
    ...value,
    secondaryTypes: Array.isArray(value.secondaryTypes) ? value.secondaryTypes : [],
    alternatives: Array.isArray(value.alternatives) ? value.alternatives : [],
    features: Array.isArray(value.features) ? value.features : [],
    uncertainty: Array.isArray(value.uncertainty) ? value.uncertainty : [],
  };
}

function usablePlan(value: QaStrategyPlan | null | undefined): QaStrategyPlan | null {
  if (!value || typeof value !== 'object' || !Array.isArray(value.decisions)) return null;
  return {
    ...value,
    selected: Array.isArray(value.selected) ? value.selected : [],
    notApplicable: Array.isArray(value.notApplicable) ? value.notApplicable : [],
    notTested: Array.isArray(value.notTested) ? value.notTested : [],
    blocked: Array.isArray(value.blocked) ? value.blocked : [],
    requiresConfiguration: Array.isArray(value.requiresConfiguration) ? value.requiresConfiguration : [],
    executionOrder: Array.isArray(value.executionOrder) ? value.executionOrder : [],
  };
}

export function formatClassificationExplanation(classification: SiteClassification): string {
  const row = usableClassification(classification) ?? classification;
  const observed = observedFeatureNames(row);
  const uncertainty = row.uncertainty ?? [];
  const alternatives = row.alternatives ?? [];
  const secondary = row.secondaryTypes ?? [];
  const why =
    row.primaryType === 'UNKNOWN'
      ? uncertainty[0] ?? 'No type reached the OBSERVED evidence threshold. Type was not invented from the domain or title.'
      : row.primaryType === 'HYBRID'
        ? uncertainty.find((item) => /multiple types/i.test(item)) ??
          `Independently qualifying types: ${secondary.join(', ') || '(none)'}.`
        : alternatives.find((item) => item.type === row.primaryType)?.reason ??
          'Recorded from deterministic evidence rules.';

  return [
    `Website type:        ${row.primaryType} (${row.confidence} ${row.confidenceBand}, completeness ${row.completeness})`,
    `Secondary types:     ${secondary.join(', ') || '(none)'}`,
    `Why this type:       ${why}`,
    `Observed capabilities: ${observed.join(', ') || '(none OBSERVED)'}`,
    'Classification is relevant only. It does not authorize payments, reservations, or heavy load, and it is not a QA verdict.',
  ].join('\n');
}

function moduleLine(id: string, decision: string, reason: string): string {
  return `  - ${id} [${decision}] ${reason}`;
}

export function formatModuleSelectionBriefing(plan: QaStrategyPlan): string {
  const row = usablePlan(plan) ?? plan;
  const selected = (row.selected ?? []).map((item) => item.id);
  const heldBack = [
    ...(row.notApplicable ?? []),
    ...(row.notTested ?? []),
    ...(row.blocked ?? []),
    ...(row.requiresConfiguration ?? []),
  ];
  return [
    `Selected (planned, not executed): ${selected.join(', ') || '(none)'}`,
    `Execution order:     ${(row.executionOrder ?? []).join(' → ') || '(none)'}`,
    'Not tested / not applicable / blocked (with reason):',
    ...(heldBack.length > 0
      ? heldBack.map((row) => moduleLine(row.id, row.decision, row.reason))
      : ['  - (none recorded)']),
  ].join('\n');
}

export function formatExecutedVersusPlanned(input: {
  plan: QaStrategyPlan;
  stages: Array<{ key?: string; status?: string; reason?: string; name?: string }>;
}): string {
  const plan = usablePlan(input.plan) ?? input.plan;
  const byKey = new Map(input.stages.filter((row) => row.key).map((row) => [row.key as string, row]));
  const lines: string[] = ['Actual execute outcomes (stage evidence, not plan selection):'];
  for (const id of plan.executionOrder ?? []) {
    const decision = (plan.decisions ?? []).find((row) => row.id === id);
    const stage = decision?.stageKey ? byKey.get(decision.stageKey) : undefined;
    if (!stage) {
      lines.push(`  - ${id} [SELECTED] no matching executed stage — not treated as tested`);
      continue;
    }
    lines.push(`  - ${id} → ${decision?.stageKey} ${stage.status ?? 'UNKNOWN'}${stage.reason ? ` (${stage.reason})` : ''}`);
  }
  return lines.join('\n');
}

export function formatQaAllIntelligenceBriefing(input: {
  classification: SiteClassification | null;
  plan: QaStrategyPlan | null;
  stages?: Array<{ key?: string; status?: string; reason?: string; name?: string }>;
}): string {
  const classification = usableClassification(input.classification);
  const plan = usablePlan(input.plan);
  if (!classification && !plan) {
    return [
      formatQaAllCommandContract(),
      'Classification and execution-plan artifacts were not present. Website type and untested modules were not invented.',
    ].join('\n');
  }

  const blocks = [formatQaAllCommandContract()];
  if (classification) blocks.push(formatClassificationExplanation(classification));
  if (plan) {
    blocks.push(formatModuleSelectionBriefing(plan));
    if (input.stages && input.stages.length > 0) {
      blocks.push(formatExecutedVersusPlanned({ plan, stages: input.stages }));
    }
  }
  return blocks.join('\n\n');
}
