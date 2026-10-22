import fs from 'fs';
import path from 'path';
import { writeJson } from '../discovery/write-json';
import { PATHS } from '../lib/paths';
import { auditIntelligence } from './audit';
import { classifyIntelligence } from './classify';
import { emptyIntelligenceArtifacts, loadIntelligenceArtifacts, type IntelligenceArtifacts } from './load-artifacts';
import { renderIntelligenceMarkdown } from './markdown';
import { diffClassifications } from './classification-refresh';
import { validatePlanForExecution } from './orchestrator-bridge';
import { planQaStrategy, resolveLivePlanContext, type PlanExecutionContext } from './plan-execution';
import { readPublicClassification } from './public-classification';
import { classifyWebsite } from './site-classify';
import type { SiteClassification } from './site-classification-types';
import { planIntelligenceStrategy } from './strategy';
import {
  INTELLIGENCE_DISCLAIMER,
  INTELLIGENCE_ENGINE_ID,
  INTELLIGENCE_LIMITATIONS,
  type IntelligenceEngineStatus,
  type IntelligenceResult,
} from './types';

export interface RunIntelligenceOptions {
  enabled?: boolean;
  artifacts?: IntelligenceArtifacts;
  now?: string;
  /** Explicit planner flags. Omitted fields fall back to env/config. */
  planContext?: Partial<PlanExecutionContext>;
  /** Public-pass classification. Injected tests pass null so leftover files are ignored. */
  previousClassification?: SiteClassification | null;
}

function resolveStatus(input: {
  enabled: boolean;
  completeness: IntelligenceResult['audit']['completeness'];
}): { status: IntelligenceEngineStatus; statusReason: string } {
  if (!input.enabled) {
    return {
      status: 'NOT_TESTED',
      statusReason: 'intelligence.enabled is false. The engine did not invent results.',
    };
  }
  if (input.completeness === 'MISSING') {
    return {
      status: 'REQUIRES_CONFIGURATION',
      statusReason: 'Discovery artifacts are missing. Run npm run discover -- <url> first.',
    };
  }
  return {
    status: 'PASS',
    statusReason:
      input.completeness === 'PARTIAL'
        ? 'Intelligence produced an honest partial audit. Gaps are recorded; they are not hidden and not filled in.'
        : 'Intelligence audited available discovery artifacts and wrote a strategy plan. This is not a website pass.',
  };
}

/**
 * Runs audit → classification → strategy planning.
 * Does not crawl and does not execute other suites.
 */
export function runIntelligenceEngine(options: RunIntelligenceOptions = {}): IntelligenceResult {
  const enabled = options.enabled !== false;
  const generatedAt = options.now ?? new Date().toISOString();
  const artifacts = enabled
    ? (options.artifacts ?? loadIntelligenceArtifacts())
    : emptyIntelligenceArtifacts();

  const audit = auditIntelligence(artifacts, generatedAt);
  const classification = classifyIntelligence(artifacts, generatedAt);
  const siteClassification = classifyWebsite(artifacts, { now: generatedAt });
  const previousClassification =
    options.previousClassification !== undefined
      ? options.previousClassification
      : options.artifacts
        ? null
        : readPublicClassification();
  const classificationRefresh = diffClassifications(
    enabled ? previousClassification : null,
    siteClassification
  );
  const strategy = planIntelligenceStrategy(classification.pages, classification.elements, generatedAt);
  const executionPlan = planQaStrategy({
    classification: siteClassification,
    now: generatedAt,
    ...resolveLivePlanContext(siteClassification),
    ...options.planContext,
  });
  const planValidation = validatePlanForExecution({
    plan: executionPlan,
    classificationUpdated: classificationRefresh.updated,
    now: generatedAt,
  });
  const { status, statusReason } = resolveStatus({ enabled, completeness: audit.completeness });

  return {
    generatedAt,
    engine: INTELLIGENCE_ENGINE_ID,
    disclaimer: INTELLIGENCE_DISCLAIMER,
    limitations: [...INTELLIGENCE_LIMITATIONS],
    enabled,
    status,
    statusReason,
    audit,
    classification,
    siteClassification,
    classificationRefresh,
    executionPlan,
    planValidation,
    strategy,
  };
}

export function writeIntelligenceArtifacts(result: IntelligenceResult): void {
  fs.mkdirSync(PATHS.reports.intelligence, { recursive: true });
  writeJson(path.join(PATHS.reports.intelligence, 'summary.json'), result);
  writeJson(path.join(PATHS.reports.intelligence, 'results.json'), result);
  writeJson(path.join(PATHS.reports.intelligence, 'audit.json'), result.audit);
  writeJson(path.join(PATHS.reports.intelligence, 'classification.json'), result.classification);
  writeJson(path.join(PATHS.reports.intelligence, 'site-classification.json'), result.siteClassification);
  writeJson(path.join(PATHS.reports.intelligence, 'classification-refresh.json'), result.classificationRefresh);
  writeJson(path.join(PATHS.reports.intelligence, 'execution-plan.json'), result.executionPlan);
  writeJson(path.join(PATHS.reports.intelligence, 'plan-validation.json'), result.planValidation);
  writeJson(path.join(PATHS.reports.intelligence, 'strategy.json'), result.strategy);
  fs.writeFileSync(path.join(PATHS.reports.intelligence, 'intelligence.md'), renderIntelligenceMarkdown(result), 'utf8');
}
