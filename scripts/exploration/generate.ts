import type { PageMap } from '../discovery/page-map';
import type { UiElementRecord } from '../discovery/ui-scan';
import type { WorkflowInventory } from '../discovery/workflows';
import type { AuthenticationOrchestrationRecord } from '../orchestrator/authentication-integration';
import type { QaConfig } from '../types';
import { explorationEnabled, resolveExplorationLimits } from './limits';
import { buildExplorationModel, type ModelEdge } from './model';
import { seededOrder } from './rng';
import type {
  ExplorationAction,
  ExplorationCatalog,
  ExplorationPromotionProposal,
  ExplorationScenario,
} from './types';

function stamp(seed: number, n: number): string {
  return `EXP-${seed}-${String(n).padStart(4, '0')}`;
}

function reindex(actions: ExplorationAction[]): ExplorationAction[] {
  return actions.map((step, index) => ({ ...step, index }));
}

function walk(
  edges: ModelEdge[],
  start: string,
  seed: number,
  maxDepth: number,
  maxActions: number,
  maxRepeat: number,
  maxPaths: number
): ExplorationAction[][] {
  const byFrom = new Map<string, ModelEdge[]>();
  for (const edge of edges.filter((row) => row.executable)) {
    const list = byFrom.get(edge.fromUrl) ?? [];
    list.push(edge);
    byFrom.set(edge.fromUrl, list);
  }
  type Node = { url: string; actions: ExplorationAction[]; repeats: Map<string, number> };
  const queue: Node[] = [{ url: start, actions: [], repeats: new Map() }];
  const unique = new Map<string, ExplorationAction[]>();
  let guard = 0;
  while (queue.length > 0 && unique.size < maxPaths && guard < maxPaths * 20) {
    guard += 1;
    const current = queue.shift();
    if (!current) break;
    if (current.actions.length > 0) {
      const key = current.actions.map((step) => `${step.url}|${step.locator}|${step.href}`).join('>');
      if (!unique.has(key)) unique.set(key, reindex(current.actions));
      if (unique.size >= maxPaths) break;
    }
    if (current.actions.length >= maxActions || current.actions.length >= maxDepth) continue;
    const nextEdges = seededOrder(byFrom.get(current.url) ?? [], seed + current.actions.length);
    for (const edge of nextEdges) {
      if (unique.size + queue.length >= maxPaths * 4) break;
      const used = current.repeats.get(edge.locator) ?? 0;
      if (used >= maxRepeat) continue;
      const step: ExplorationAction = {
        index: current.actions.length,
        kind: 'click-link',
        url: edge.fromUrl,
        locator: edge.locator,
        href: edge.href,
        sourceFeature: edge.sourceFeature,
      };
      const repeats = new Map(current.repeats);
      repeats.set(edge.locator, used + 1);
      queue.push({ url: edge.toUrl, actions: [...current.actions, step], repeats });
    }
  }
  return [...unique.values()].sort(
    (a, b) => a.length - b.length || a[0].sourceFeature.localeCompare(b[0].sourceFeature)
  );
}

export function generateExplorationCatalog(input: {
  pageMap: PageMap;
  elements: UiElementRecord[];
  workflows?: WorkflowInventory | null;
  config: QaConfig;
  orchestration?: AuthenticationOrchestrationRecord | null;
  generatedAt?: string;
}): ExplorationCatalog {
  const limits = resolveExplorationLimits(input.config);
  const enabled = explorationEnabled(input.config);
  const model = buildExplorationModel(input);
  const proposals: ExplorationPromotionProposal[] = [];
  const scenarios: ExplorationScenario[] = [];

  const push = (scenario: ExplorationScenario) => {
    if (scenarios.length >= limits.maxScenarios) return;
    scenarios.push(scenario);
    if (scenario.status === 'requires-review' || scenario.status === 'blocked') {
      proposals.push({
        scenarioId: scenario.id,
        reason: scenario.statusReason,
        targetSuite: 'review-only',
      });
    }
  };

  if (!enabled) {
    return {
      generatedAt: input.generatedAt ?? new Date().toISOString(),
      enabled: false,
      seed: limits.seed,
      limits,
      officialCoverage: false,
      note: 'Exploration is disabled. No scenarios were generated. Official coverage is unchanged.',
      scenarios: [],
      promotionProposals: [],
    };
  }

  let n = 1;
  for (const negative of model.negatives) {
    const id = stamp(limits.seed, n);
    n += 1;
    push({
      id,
      sourceFeature: negative.sourceFeature,
      preconditions: [
        `Page ${negative.url} was discovered.`,
        'Field was observed as required.',
        negative.authenticated ? 'Authenticated session is a prerequisite.' : 'Public page.',
      ],
      actions: [
        {
          index: 0,
          kind: 'fill-no-submit',
          url: negative.url,
          locator: negative.locator,
          fillValue: negative.fillValue,
          sourceFeature: negative.sourceFeature,
        },
      ],
      expectedOutcome: {
        kind: negative.executable ? 'evidence' : 'blocked',
        statement: negative.statement,
      },
      safetyLevel: negative.safety,
      prerequisites: negative.authenticated ? ['QA_AUTH_USE_SESSION'] : [],
      evidenceRequirements: ['locator visible', 'constraint validity after empty fill', 'no form submit'],
      seed: limits.seed,
      status: negative.executable ? 'generated' : negative.blockReason?.includes('Protected') ? 'blocked' : 'requires-review',
      statusReason: negative.executable
        ? 'Negative path uses an observed required field. Empty fill does not submit.'
        : negative.blockReason ?? 'Not executable.',
    });
  }

  const walks = walk(
    model.edges,
    input.pageMap.seedUrl,
    limits.seed,
    limits.maxDepth,
    limits.maxActions,
    limits.maxRepeatPerLocator,
    limits.maxScenarios
  );
  for (const actions of walks) {
    const id = stamp(limits.seed, n);
    n += 1;
    const feature = actions[0]?.sourceFeature ?? input.pageMap.seedUrl;
    push({
      id,
      sourceFeature: feature,
      preconditions: [
        `Seed ${input.pageMap.seedUrl} was discovered.`,
        'Each hop uses an in-scope observed link.',
        model.invariants.length > 0 ? 'Configured content invariants are recorded but not asserted unless the control text matches them.' : 'No configured business invariant applies to this hop.',
      ],
      actions,
      expectedOutcome: {
        kind: 'evidence',
        statement: 'Each click-link lands on the observed href. No business outcome is asserted.',
      },
      safetyLevel: 'safe',
      prerequisites: [],
      evidenceRequirements: ['stable locator', 'observed href', 'domcontentloaded'],
      seed: limits.seed,
      status: 'generated',
      statusReason: 'State transition uses observed same-origin links only.',
    });
  }

  for (const edge of model.edges.filter((row) => !row.executable)) {
    const id = stamp(limits.seed, n);
    n += 1;
    push({
      id,
      sourceFeature: edge.sourceFeature,
      preconditions: [`Link on ${edge.fromUrl} was observed.`],
      actions: [],
      expectedOutcome: {
        kind: 'blocked',
        statement: edge.blockReason ?? 'Transition is not executable.',
      },
      safetyLevel: edge.safety,
      prerequisites: edge.authenticated ? ['authenticated session'] : [],
      evidenceRequirements: ['discovery record only'],
      seed: limits.seed,
      status: edge.safety === 'destructive' || edge.blockReason?.includes('Protected') || edge.blockReason?.includes('Manual')
        ? 'blocked'
        : 'requires-review',
      statusReason: edge.blockReason ?? 'Invalid transition.',
    });
  }

  for (const workflow of model.blockedWorkflows) {
    const id = stamp(limits.seed, n);
    n += 1;
    push({
      id,
      sourceFeature: workflow.id,
      preconditions: ['Workflow was inferred from discovery evidence.'],
      actions: [],
      expectedOutcome: { kind: 'blocked', statement: workflow.reason },
      safetyLevel: 'destructive',
      prerequisites: [],
      evidenceRequirements: ['workflow id'],
      seed: limits.seed,
      status: 'blocked',
      statusReason: workflow.reason,
    });
  }

  return {
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    enabled: true,
    seed: limits.seed,
    limits,
    officialCoverage: false,
    note:
      'Generated scenarios are not official coverage until executed. Unexecuted rows stay status generated. Promotion proposals are review-only and are not written into the trusted regression suite.',
    scenarios,
    promotionProposals: proposals,
  };
}
