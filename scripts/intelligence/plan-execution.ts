import { loadConfig } from '../lib/load-config';
import { readLastTargetUrl } from '../lib/last-target';
import { QA_DECISION_POLICY, decisionGate, type DecisionGate } from './decision-policy';
import type { ClassificationEvidence, SiteClassification, SiteType } from './site-classification-types';
import { QA_MODULE_REGISTRY, getModuleDefinition } from './module-registry';
import {
  QA_STRATEGY_PLAN_SCHEMA,
  QA_STRATEGY_PLAN_VERSION,
  type CapabilityModuleDefinition,
  type ModuleDecision,
  type ModulePlanDecision,
  type PrerequisiteCheck,
  type QaStrategyPlan,
} from './plan-execution-types';

export const QA_STRATEGY_PLAN_NOTE = `QA Strategy Plan v1. ${QA_DECISION_POLICY} Decisions are not test results. The planner does not execute suites or invent PASS/FAIL.`;

const ALWAYS_SELECTABLE_WITHOUT_URL = new Set([
  'preflight',
  'failure-analysis',
  'retest',
  'coverage',
  'reporting-allure',
  'reporting-final',
]);

export interface PlanExecutionContext {
  websiteUrlPresent: boolean;
  apiUrlPresent: boolean;
  credentialsPresent: boolean;
  authorizeHeavy: boolean;
  authorizePayments: boolean;
  documentedWorkflows: boolean;
  discoveryArtifactsPresent: boolean;
}

export interface PlanQaStrategyInput extends Partial<PlanExecutionContext> {
  classification: SiteClassification;
  now?: string;
}

function featureByName(classification: SiteClassification, name: string): ClassificationEvidence | undefined {
  return classification.features.find((row) => row.feature === name);
}

function classificationTypes(classification: SiteClassification): SiteType[] {
  if (classification.primaryType === 'HYBRID') {
    return ['HYBRID', ...classification.secondaryTypes];
  }
  return [classification.primaryType, ...classification.secondaryTypes];
}

function typeMatches(mod: CapabilityModuleDefinition, classification: SiteClassification): boolean {
  if (mod.applicableTypes === '*') return true;
  const types = classificationTypes(classification);
  return mod.applicableTypes.some((type) => types.includes(type));
}

function isUncertain(classification: SiteClassification): boolean {
  return (
    classification.primaryType === 'UNKNOWN' ||
    classification.confidenceBand === 'none' ||
    classification.completeness === 'MISSING'
  );
}

function checkPrerequisite(id: string, ctx: PlanExecutionContext): PrerequisiteCheck {
  const table: Record<string, () => PrerequisiteCheck> = {
    'website-url': () => ({
      id,
      status: ctx.websiteUrlPresent ? 'MET' : 'MISSING',
      detail: ctx.websiteUrlPresent
        ? 'A website URL is available for this plan.'
        : 'No website URL is configured. Public-page modules that need a target stay REQUIRES_CONFIGURATION.',
    }),
    'discovery-artifacts': () => {
      if (ctx.discoveryArtifactsPresent) {
        return { id, status: 'MET', detail: 'Discovery artifacts are present.' };
      }
      if (ctx.websiteUrlPresent) {
        return {
          id,
          status: 'MET',
          detail: 'Discovery is planned first and will produce artifacts. Nothing was invented.',
        };
      }
      return {
        id,
        status: 'MISSING',
        detail: 'No discovery artifacts and no website URL. Downstream modules cannot run.',
      };
    },
    credentials: () => ({
      id,
      status: ctx.credentialsPresent ? 'MET' : 'MISSING',
      detail: ctx.credentialsPresent
        ? 'QA_USERNAME and QA_PASSWORD are present.'
        : 'Credentials are missing. Public-page testing is not blocked.',
    }),
    'api-url': () => ({
      id,
      status: ctx.apiUrlPresent ? 'MET' : 'MISSING',
      detail: ctx.apiUrlPresent
        ? 'A documented API URL is present.'
        : 'No documented API URL. API modules stay REQUIRES_CONFIGURATION — endpoints are not invented.',
    }),
    'authorize-heavy': () => ({
      id,
      status: ctx.authorizeHeavy ? 'MET' : 'MISSING',
      detail: ctx.authorizeHeavy
        ? 'Heavy performance is explicitly authorized.'
        : 'Heavy JMeter is not authorized (--authorize-heavy / QA_PERF_AUTHORIZE).',
    }),
    'authorize-payments': () => ({
      id,
      status: ctx.authorizePayments ? 'MET' : 'MISSING',
      detail: ctx.authorizePayments
        ? 'Payment/reservation mutations are explicitly authorized.'
        : 'Live purchases, payments, reservations, and cancellations are not authorized.',
    }),
    'documented-workflows': () => ({
      id,
      status: ctx.documentedWorkflows ? 'MET' : 'MISSING',
      detail: ctx.documentedWorkflows
        ? 'Documented correlated workflows are present in config.'
        : 'No documented workflows. Correlation does not invent UI/API pairs.',
    }),
  };

  const resolve = table[id];
  if (resolve) return resolve();
  return { id, status: 'NOT_TESTED', detail: `Prerequisite "${id}" has no resolver. It was not assumed MET.` };
}

function missingPrereqs(checks: PrerequisiteCheck[]): PrerequisiteCheck[] {
  return checks.filter((row) => row.status === 'MISSING');
}

function envDecisionFromPrereqs(
  mod: CapabilityModuleDefinition,
  missing: PrerequisiteCheck[]
): { decision: ModuleDecision; reason: string } | null {
  if (missing.length === 0) return null;

  const ids = missing.map((row) => row.id);
  if (ids.includes('authorize-payments') || ids.includes('authorize-heavy')) {
    return {
      decision: 'BLOCKED',
      reason: `Prerequisite missing: ${ids.join(', ')}. Safety gate — not skipped silently.`,
    };
  }
  if (ids.includes('credentials') && (mod.id === 'orders' || mod.safety === 'destructive-forbidden')) {
    return {
      decision: 'BLOCKED',
      reason: 'Credentials and/or authorization are missing for a high-risk mutation module. Public-page testing is not blocked.',
    };
  }
  if (ids.includes('website-url') && ALWAYS_SELECTABLE_WITHOUT_URL.has(mod.id)) {
    return null;
  }
  return {
    decision: 'REQUIRES_CONFIGURATION',
    reason: `Prerequisite missing: ${ids.join(', ')}. Public-page baseline is not blocked by missing credentials.`,
  };
}

function decideModule(
  mod: CapabilityModuleDefinition,
  classification: SiteClassification,
  ctx: PlanExecutionContext
): ModulePlanDecision {
  const prerequisites = mod.prerequisites.map((id) => checkPrerequisite(id, ctx));
  const evidenceRefs: string[] = [`classification:${classification.primaryType}`];
  const matchesType = typeMatches(mod, classification);
  const uncertain = isUncertain(classification);
  const baseline = mod.kind === 'baseline';

  const finish = (
    decision: ModuleDecision,
    reason: string,
    extraRefs: string[] = [],
    gates: DecisionGate = decisionGate('evidence', true, true)
  ): ModulePlanDecision => ({
    id: mod.id,
    purpose: mod.purpose,
    kind: mod.kind,
    decision,
    reason,
    evidenceRefs: [...new Set([...evidenceRefs, ...extraRefs])],
    prerequisites,
    npmScript: decision === 'SELECTED' ? mod.npmScript : null,
    stageKey: decision === 'SELECTED' ? mod.stageKey : null,
    riskLevel: mod.riskLevel,
    safety: mod.safety,
    outputContract: mod.outputContract,
    implemented: mod.implemented,
    ...gates,
  });

  let observedRequired = 0;
  let missingRequired = 0;
  let uncertainRequired = 0;
  for (const rule of mod.requiredFeatures) {
    const feat = featureByName(classification, rule.feature);
    if (!feat) {
      uncertainRequired += 1;
      continue;
    }
    evidenceRefs.push(feat.id);
    if (feat.status === 'NOT_FOUND') {
      missingRequired += 1;
    } else if (feat.status === 'OBSERVED') {
      observedRequired += 1;
    } else {
      uncertainRequired += 1;
    }
  }

  const relevant = baseline || matchesType || observedRequired > 0;

  for (const rule of mod.contradictingFeatures) {
    const feat = featureByName(classification, rule.feature);
    if (feat && feat.status === rule.status) {
      evidenceRefs.push(feat.id);
      if (baseline) continue;
      return finish(
        'NOT_APPLICABLE',
        `Feature "${rule.feature}" is ${feat.status}. Type ${classification.primaryType} does not override contradicting evidence.`,
        [feat.id],
        decisionGate('capability', relevant)
      );
    }
  }

  if (!relevant) {
    return finish(
      'NOT_APPLICABLE',
      `Type ${classification.primaryType} is outside this module's applicable types and no required feature was OBSERVED.`,
      [],
      decisionGate('classification', false)
    );
  }

  if (mod.kind === 'conditional' && missingRequired > 0) {
    return finish(
      'NOT_APPLICABLE',
      `Required feature evidence is NOT_FOUND. Type ${classification.primaryType} does not make this module applicable.`,
      [],
      decisionGate('capability', relevant)
    );
  }

  if (mod.kind === 'conditional' && mod.requiredFeatures.length > 0 && observedRequired === 0) {
    if (matchesType && !uncertain) {
      return finish(
        'NOT_TESTED',
        `Type ${classification.primaryType} is relevant but required feature(s) are not OBSERVED (${uncertainRequired} uncertain). Not selected from type alone.`,
        [],
        decisionGate('capability', true)
      );
    }
    return finish(
      'NOT_APPLICABLE',
      uncertain
        ? 'Classification is uncertain and required features are not OBSERVED. Conservative plan keeps baseline only.'
        : `No OBSERVED feature evidence and type ${classification.primaryType} does not independently make this module applicable.`,
      [],
      decisionGate('capability', relevant)
    );
  }

  if (
    mod.kind === 'conditional' &&
    mod.requiredFeatures.length === 0 &&
    uncertain &&
    mod.safety === 'read-only'
  ) {
    return finish(
      'NOT_TESTED',
      'Classification is uncertain. Conditional module without OBSERVED feature evidence is not selected. Optional manual review.',
      [],
      decisionGate('capability', true)
    );
  }

  if (mod.safety === 'destructive-forbidden' && observedRequired === 0) {
    return finish(
      'NOT_TESTED',
      `Payment, order, or reservation tests are not applicable from type ${classification.primaryType} alone. They need OBSERVED capability evidence, a sandbox or safe plan, and authorization.`,
      [],
      decisionGate('capability', relevant)
    );
  }

  if (mod.safety === 'authorize-heavy' && !ctx.authorizeHeavy) {
    return finish(
      'BLOCKED',
      'Heavy performance profiles are blocked until --authorize-heavy / QA_PERF_AUTHORIZE is set and the host is allowlisted.',
      [],
      decisionGate('safety', relevant, true)
    );
  }

  if (mod.safety === 'destructive-forbidden' && !ctx.authorizePayments) {
    return finish(
      'BLOCKED',
      'Live purchases, payments, reservations, cancellations, or production data changes are forbidden without explicit authorization and a safe plan.',
      [],
      decisionGate('safety', relevant, true)
    );
  }

  const missing = missingPrereqs(prerequisites);
  const envDecision = envDecisionFromPrereqs(mod, missing);
  const skipEnvHold =
    mod.kind === 'baseline' &&
    envDecision?.decision === 'REQUIRES_CONFIGURATION' &&
    ALWAYS_SELECTABLE_WITHOUT_URL.has(mod.id);
  if (envDecision && !skipEnvHold) {
    const gate =
      envDecision.decision === 'BLOCKED' && missing.some((row) => row.id.startsWith('authorize-'))
        ? decisionGate('safety', relevant, true)
        : decisionGate('prerequisite', relevant, true);
    return finish(envDecision.decision, envDecision.reason, [], gate);
  }

  if (!mod.implemented) {
    return finish(
      'NOT_TESTED',
      'Capability is applicable from evidence, but no dedicated runner is implemented. The planner did not invent results.',
      [],
      decisionGate('evidence', relevant, true)
    );
  }

  if (baseline) {
    return finish(
      'SELECTED',
      `Baseline module. Always planned when prerequisites allow. Type ${classification.primaryType} does not skip safety, coverage, or reporting.`,
      [],
      decisionGate('evidence', true, true)
    );
  }

  return finish(
    'SELECTED',
    observedRequired > 0
      ? `Selected from OBSERVED feature evidence (${mod.requiredFeatures.map((row) => row.feature).join(', ') || 'none'}). Type ${classification.primaryType} did not have to match.`
      : `Selected because type ${classification.primaryType} is relevant, no contradicting capability was found, and prerequisites plus safety allow it.`,
    [],
    decisionGate('evidence', true, true)
  );
}

function topologicalOrder(selectedIds: string[]): string[] {
  const selected = new Set(selectedIds);
  const incoming = new Map<string, number>();
  const edges = new Map<string, string[]>();

  for (const id of selectedIds) {
    incoming.set(id, 0);
    edges.set(id, []);
  }

  for (const id of selectedIds) {
    const mod = getModuleDefinition(id);
    if (!mod) continue;
    for (const dep of mod.executionDependencies) {
      if (!selected.has(dep)) continue;
      edges.get(dep)?.push(id);
      incoming.set(id, (incoming.get(id) ?? 0) + 1);
    }
  }

  const queue = selectedIds.filter((id) => (incoming.get(id) ?? 0) === 0);
  const ordered: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id) break;
    ordered.push(id);
    for (const next of edges.get(id) ?? []) {
      const nextCount = (incoming.get(next) ?? 1) - 1;
      incoming.set(next, nextCount);
      if (nextCount === 0) queue.push(next);
    }
  }

  for (const id of selectedIds) {
    if (!ordered.includes(id)) ordered.push(id);
  }
  return ordered;
}

function safetyRestrictions(ctx: PlanExecutionContext): string[] {
  const rows = [
    'Generated checks never submit forms or click state-changing controls.',
    'Live purchases, payments, and production data changes are forbidden without explicit authorization and a safe plan.',
    'Heavy JMeter profiles require --authorize-heavy / QA_PERF_AUTHORIZE and an allowlisted host.',
    'Missing credentials must not block public-page testing.',
    'This plan is not a test result. Modules are not claimed PASS or FAIL.',
  ];
  if (!ctx.authorizePayments) {
    rows.push('Payment sandbox, orders, reservations, and cancellations stay BLOCKED.');
  }
  if (!ctx.authorizeHeavy) {
    rows.push('Heavy performance profiles stay BLOCKED.');
  }
  return rows;
}

function unresolvedUncertainties(classification: SiteClassification, decisions: ModulePlanDecision[]): string[] {
  const rows = [...classification.uncertainty];
  if (isUncertain(classification)) {
    rows.push(
      `Classification is ${classification.primaryType} (${classification.confidenceBand}, completeness ${classification.completeness}). Conservative baseline is planned; optional manual review is recommended.`
    );
  }
  const notTestedApplicable = decisions.filter((row) => row.decision === 'NOT_TESTED' && row.kind === 'conditional');
  if (notTestedApplicable.length > 0) {
    rows.push(
      `Conditional capabilities recorded as NOT_TESTED (no runner or uncertain evidence): ${notTestedApplicable
        .map((row) => row.id)
        .join(', ')}.`
    );
  }
  return [...new Set(rows)];
}

function resolveContext(input: PlanQaStrategyInput): PlanExecutionContext {
  return {
    websiteUrlPresent: input.websiteUrlPresent ?? Boolean(input.classification.seedUrl),
    apiUrlPresent: input.apiUrlPresent ?? false,
    credentialsPresent: input.credentialsPresent ?? false,
    authorizeHeavy: input.authorizeHeavy ?? false,
    authorizePayments: input.authorizePayments ?? false,
    documentedWorkflows: input.documentedWorkflows ?? false,
    discoveryArtifactsPresent:
      input.discoveryArtifactsPresent ?? input.classification.completeness !== 'MISSING',
  };
}

/**
 * Builds a machine-readable QA execution plan from site classification.
 * Does not execute suites and does not invent results.
 */
export function planQaStrategy(input: PlanQaStrategyInput): QaStrategyPlan {
  const generatedAt = input.now ?? new Date().toISOString();
  const { classification } = input;
  const ctx = resolveContext(input);

  const decisions = QA_MODULE_REGISTRY.map((mod) => decideModule(mod, classification, ctx));
  const selected = decisions.filter((row) => row.decision === 'SELECTED');
  const notApplicable = decisions.filter((row) => row.decision === 'NOT_APPLICABLE');
  const notTested = decisions.filter((row) => row.decision === 'NOT_TESTED');
  const blocked = decisions.filter((row) => row.decision === 'BLOCKED');
  const requiresConfiguration = decisions.filter((row) => row.decision === 'REQUIRES_CONFIGURATION');

  return {
    schema: QA_STRATEGY_PLAN_SCHEMA,
    version: QA_STRATEGY_PLAN_VERSION,
    generatedAt,
    classification: {
      primaryType: classification.primaryType,
      secondaryTypes: classification.secondaryTypes,
      confidence: classification.confidence,
      confidenceBand: classification.confidenceBand,
      completeness: classification.completeness,
    },
    selected,
    notApplicable,
    notTested,
    blocked,
    requiresConfiguration,
    decisions,
    executionOrder: topologicalOrder(selected.map((row) => row.id)),
    safetyRestrictions: safetyRestrictions(ctx),
    unresolvedUncertainties: unresolvedUncertainties(classification, decisions),
    note: QA_STRATEGY_PLAN_NOTE,
  };
}

export function defaultPlanContext(): PlanExecutionContext {
  return {
    websiteUrlPresent: false,
    apiUrlPresent: false,
    credentialsPresent: false,
    authorizeHeavy: false,
    authorizePayments: false,
    documentedWorkflows: false,
    discoveryArtifactsPresent: false,
  };
}

/** Reads env/config. Missing values stay false — never assumed authorized. */
export function resolveLivePlanContext(classification: SiteClassification): PlanExecutionContext {
  let documentedWorkflows = false;
  let configApi = false;
  let configWebsite = false;
  try {
    const config = loadConfig();
    documentedWorkflows = Array.isArray(config.workflows?.correlated) && config.workflows.correlated.length > 0;
    configApi = Boolean(config.urls?.api?.trim());
    configWebsite = Boolean(config.urls?.website?.trim());
  } catch {
    // Config unreadable. Do not invent URLs or workflows.
  }

  const websiteUrlPresent =
    Boolean(classification.seedUrl) ||
    Boolean(process.env.QA_WEBSITE_URL?.trim()) ||
    Boolean(process.env.QA_PLAYWRIGHT_BASE_URL?.trim()) ||
    Boolean(readLastTargetUrl()) ||
    configWebsite;

  return {
    websiteUrlPresent,
    apiUrlPresent: Boolean(process.env.QA_API_URL?.trim()) || configApi,
    credentialsPresent: Boolean(process.env.QA_USERNAME?.trim() && process.env.QA_PASSWORD?.trim()),
    authorizeHeavy:
      process.env.QA_PERF_AUTHORIZE === 'true' ||
      process.env.QA_PERF_AUTHORIZE === '1' ||
      process.argv.includes('--authorize-heavy'),
    authorizePayments: process.env.QA_AUTHORIZE_PAYMENTS === 'true' || process.env.QA_AUTHORIZE_PAYMENTS === '1',
    documentedWorkflows,
    discoveryArtifactsPresent: classification.completeness !== 'MISSING',
  };
}
