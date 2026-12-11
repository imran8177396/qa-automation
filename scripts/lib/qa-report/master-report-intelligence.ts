import fs from 'fs';
import path from 'path';
import { readJsonIfExists } from '../../discovery/write-json';
import type { DiscoveryResult } from '../../discovery/types';
import type { ClassificationRefresh } from '../../intelligence/classification-refresh';
import type { PlanValidation } from '../../intelligence/orchestrator-bridge';
import type { ModulePlanDecision, QaStrategyPlan } from '../../intelligence/plan-execution-types';
import {
  auditIntelligenceReporting,
  moduleResultFromPlanAndStage,
  type IntelligenceReportAudit,
  type ModuleExecutionRow,
} from '../../intelligence/reporting-audit';
import type { SiteClassification } from '../../intelligence/site-classification-types';
import type { AuthenticationOrchestrationRecord } from '../../orchestrator/authentication-integration';
import { NOT_AVAILABLE } from '../suite-origin';
import { sanitizeReportText } from './master-report-authentication';
import type { MasterReportSection, MasterSubsection, MasterTable } from './master-report-model';

export const INTELLIGENCE_SECTION_SUBTITLES = [
  'Website Overview',
  'Primary Classification',
  'Secondary Classifications',
  'Confidence and Uncertainty',
  'Classification Evidence',
  'Detected Capabilities',
  'Authentication Assessment',
  'Selected QA Modules',
  'Skipped Modules and Reasons',
  'Blocked Modules and Reasons',
  'Execution Dependencies',
  'Actual Executed Modules',
  'Module Results',
  'Coverage and Uncovered Capabilities',
  'Final QA Verdict',
] as const;

export interface IntelligenceReportContext {
  reportsRoot: string;
  folderPath: string;
  preferHistoryModules: boolean;
  stages: Map<string, { key?: string; status?: string; reason?: string; executedCount?: number }>;
  baseUrl: string;
  overallStatus: string;
  qualityGateStatus: string;
}

function asText(value: unknown, fallback = NOT_AVAILABLE): string {
  if (value == null) return fallback;
  const text = sanitizeReportText(String(value).trim());
  return text || fallback;
}

function intelFile<T>(ctx: IntelligenceReportContext, fileName: string): T | null {
  const archived = path.join(ctx.folderPath, 'modules', 'intelligence', fileName);
  const current = path.join(ctx.reportsRoot, 'intelligence', fileName);
  if (ctx.preferHistoryModules && fs.existsSync(archived)) return readJsonIfExists<T>(archived);
  return readJsonIfExists<T>(current) ?? readJsonIfExists<T>(archived);
}

function discoveryFile<T>(ctx: IntelligenceReportContext, fileName: string): T | null {
  const archived = path.join(ctx.folderPath, 'modules', 'discovery', fileName);
  const current = path.join(ctx.reportsRoot, 'discovery', fileName);
  if (ctx.preferHistoryModules && fs.existsSync(archived)) return readJsonIfExists<T>(archived);
  return readJsonIfExists<T>(current) ?? readJsonIfExists<T>(archived);
}

function sub(
  id: string,
  title: string,
  status: string,
  fields: MasterSubsection['fields'],
  paragraphs: string[] = [],
  tables: MasterTable[] = [],
  lists: string[] = []
): MasterSubsection {
  return { id, title, status, fields, paragraphs, tables, lists };
}

function resultRows(plan: QaStrategyPlan, ctx: IntelligenceReportContext): ModuleExecutionRow[] {
  return (plan.decisions ?? []).map((row) => {
    const stage = row.stageKey ? ctx.stages.get(row.stageKey) : undefined;
    const mapped = moduleResultFromPlanAndStage({
      decision: row.decision,
      safety: row.safety,
      stageKey: row.stageKey,
      stageStatus: stage?.status,
    });
    return {
      id: row.id,
      decision: row.decision,
      planned: mapped.planned,
      executed: mapped.executed,
      result: mapped.result,
      safety: row.safety,
      stageKey: row.stageKey,
    };
  });
}

function decisionTable(rows: ModulePlanDecision[], caption: string, emptyReason: string): MasterTable {
  return {
    caption,
    headers: ['Module', 'Decision', 'Gate', 'Reason', 'Evidence', 'Stage', 'Implemented'],
    rows: rows.map((row) => [
      asText(row.id),
      asText(row.decision),
      asText(row.gate),
      asText(row.reason),
      asText((row.evidenceRefs ?? []).join(', ')),
      asText(row.stageKey),
      row.implemented ? 'true' : 'false',
    ]),
    emptyReason,
  };
}

function sectionStatusFromAudit(audit: IntelligenceReportAudit, hasData: boolean): string {
  if (!hasData) return 'NOT_EXECUTED';
  if (audit.failed > 0) return 'FAIL';
  if (audit.blocked > 0) return 'BLOCKED';
  if (audit.warnings > 0) return 'WARNING';
  return 'RECORDED';
}

function verdictFromResults(
  rows: ModuleExecutionRow[],
  qualityGateStatus: string,
  overallStatus: string
): { status: string; detail: string } {
  const executed = rows.filter((row) => row.executed);
  const executedFails = executed.filter((row) => row.result === 'FAIL');
  if (executedFails.length > 0) {
    return {
      status: 'FAIL',
      detail: `Executed module failures: ${executedFails.map((row) => row.id).join(', ')}. Plan selection is not a pass.`,
    };
  }
  const gate = (qualityGateStatus || overallStatus || '').toUpperCase();
  if (gate === 'FAIL') {
    return { status: 'FAIL', detail: `Quality gate is FAIL. Intelligence selection does not override executed results.` };
  }
  if (gate === 'BLOCKED') {
    return { status: 'BLOCKED', detail: 'Quality gate is BLOCKED. Missing execution is not treated as PASS.' };
  }
  if (executed.length === 0) {
    return {
      status: 'NOT_TESTED',
      detail: 'No planned module has an executed stage result. Selected-in-plan is not tested.',
    };
  }
  if (gate === 'PASS' || executed.every((row) => row.result === 'PASS' || row.result === 'RECORDED')) {
    return {
      status: gate === 'PASS' ? 'PASS' : 'RECORDED',
      detail: `${executed.length} module(s) have executed stage evidence. Skipped/blocked/unknown modules are excluded from PASS.`,
    };
  }
  return { status: asText(qualityGateStatus || overallStatus, 'RECORDED'), detail: 'Verdict uses executed stage evidence and the quality gate, not the plan list.' };
}

export function buildIntelligenceSectionBody(ctx: IntelligenceReportContext): Omit<
  MasterReportSection,
  'id' | 'number' | 'title' | 'heading' | 'kind' | 'displayStatus'
> | null {
  const classification = intelFile<SiteClassification>(ctx, 'site-classification.json');
  const plan = intelFile<QaStrategyPlan>(ctx, 'execution-plan.json');
  const refresh = intelFile<ClassificationRefresh>(ctx, 'classification-refresh.json');
  const validation = intelFile<PlanValidation>(ctx, 'plan-validation.json');
  const discovery = discoveryFile<DiscoveryResult>(ctx, 'discovery.json');
  const orchestration = discoveryFile<AuthenticationOrchestrationRecord>(ctx, 'authentication-orchestration.json');

  if (!classification && !plan) return null;

  const rows = plan ? resultRows(plan, ctx) : [];
  const executed = rows.filter((row) => row.executed);
  const planned = rows.filter((row) => row.planned);
  const skipped = plan ? [...(plan.notApplicable ?? []), ...(plan.notTested ?? [])] : [];
  const blocked = plan ? [...(plan.blocked ?? []), ...(plan.requiresConfiguration ?? [])] : [];
  const observed = (classification?.features ?? []).filter((row) => row.status === 'OBSERVED');
  const subsections: MasterSubsection[] = [];

  subsections.push(
    sub(
      'website-overview',
      'Website Overview',
      classification ? 'RECORDED' : 'NOT_TESTED',
      [
        { label: 'Seed URL', value: asText(classification?.seedUrl ?? ctx.baseUrl) },
        { label: 'Pages in discovery', value: discovery ? String(discovery.pages?.length ?? 0) : NOT_AVAILABLE },
        { label: 'Classification completeness', value: asText(classification?.completeness) },
        { label: 'Method', value: asText(classification?.method) },
      ],
      [
        'Overview is taken from discovery and classification artifacts only. A homepage title is not a website type.',
      ]
    )
  );

  subsections.push(
    sub(
      'primary-classification',
      'Primary Classification',
      classification ? 'RECORDED' : 'NOT_TESTED',
      [
        { label: 'Primary type', value: asText(classification?.primaryType) },
        { label: 'Confidence', value: classification ? String(classification.confidence) : NOT_AVAILABLE },
        { label: 'Confidence band', value: asText(classification?.confidenceBand) },
      ],
      classification
        ? [
            `Primary type is ${classification.primaryType}. This is an evidence label, not a QA verdict and not a claim that tests passed.`,
          ]
        : ['Primary classification was not present.']
    )
  );

  subsections.push(
    sub(
      'secondary-classifications',
      'Secondary Classifications',
      classification?.secondaryTypes?.length ? 'RECORDED' : 'NOT_APPLICABLE',
      [{ label: 'Secondary types', value: classification?.secondaryTypes?.join(', ') || '(none)' }],
      [
        classification?.primaryType === 'HYBRID'
          ? 'HYBRID uses the union of independently qualifying types. Shared stages still run once.'
          : 'Secondary types are recorded only when independently qualified. They are not invented from the domain name.',
      ]
    )
  );

  subsections.push(
    sub(
      'confidence-uncertainty',
      'Confidence and Uncertainty',
      classification?.uncertainty?.length ? 'WARNING' : classification ? 'RECORDED' : 'NOT_TESTED',
      [
        { label: 'Confidence', value: classification ? `${classification.confidence} (${classification.confidenceBand})` : NOT_AVAILABLE },
        { label: 'AI used', value: classification ? String(classification.aiUsed) : NOT_AVAILABLE },
        { label: 'Plan refresh', value: asText(refresh?.reason, 'No refresh artifact') },
      ],
      [],
      [],
      (classification?.uncertainty ?? []).map((row) => sanitizeReportText(row))
    )
  );

  subsections.push(
    sub(
      'classification-evidence',
      'Classification Evidence',
      observed.length > 0 ? 'RECORDED' : classification ? 'WARNING' : 'NOT_TESTED',
      [{ label: 'Feature rows', value: String(classification?.features?.length ?? 0) }],
      ['INFERRED or keyword-only rows cannot set the primary type. Missing evidence stays NOT_FOUND / NOT_TESTED.'],
      [
        {
          caption: 'Classification feature evidence',
          headers: ['Id', 'Feature', 'Status', 'Detail'],
          rows: (classification?.features ?? []).map((row) => [
            asText(row.id),
            asText(row.feature),
            asText(row.status),
            asText(row.detail),
          ]),
          emptyReason: 'No classification features were present.',
        },
      ]
    )
  );

  subsections.push(
    sub(
      'detected-capabilities',
      'Detected Capabilities',
      observed.length > 0 ? 'RECORDED' : 'NOT_TESTED',
      [{ label: 'OBSERVED capabilities', value: observed.map((row) => row.feature).join(', ') || '(none)' }],
      ['Capabilities are OBSERVED features only. A checkout page is not payment processing. A login page is not site-wide authentication.']
    )
  );

  const loginObserved = observed.some((row) => row.feature === 'login_form');
  subsections.push(
    sub(
      'authentication-assessment',
      'Authentication Assessment',
      orchestration?.protectedTesting.status === 'BLOCKED'
        ? 'BLOCKED'
        : loginObserved
          ? 'RECORDED'
          : 'NOT_APPLICABLE',
      [
        { label: 'Login form', value: loginObserved ? 'OBSERVED' : asText(classification?.features?.find((row) => row.feature === 'login_form')?.status) },
        { label: 'Orchestration case', value: asText(orchestration?.caseId) },
        { label: 'Protected testing', value: asText(orchestration?.protectedTesting.status) },
        { label: 'Public testing continues', value: orchestration ? String(orchestration.publicTestingContinues) : NOT_AVAILABLE },
      ],
      [
        sanitizeReportText(
          orchestration?.protectedTesting.reason ??
            'Missing credentials must not block public-page testing. A login page does not prove the whole site requires authentication.'
        ),
      ]
    )
  );

  subsections.push(
    sub(
      'selected-qa-modules',
      'Selected QA Modules',
      planned.length > 0 ? 'RECORDED' : 'NOT_TESTED',
      [
        { label: 'Selected (planned)', value: String(plan?.selected?.length ?? 0) },
        { label: 'Note', value: 'SELECTED means planned. It does not mean tested or passed.' },
      ],
      [asText(plan?.note)],
      [decisionTable(plan?.selected ?? [], 'Selected QA modules (planned, not executed)', 'No modules were selected.')]
    )
  );

  subsections.push(
    sub(
      'skipped-modules',
      'Skipped Modules and Reasons',
      skipped.length > 0 ? 'NOT_TESTED' : 'RECORDED',
      [{ label: 'NOT_APPLICABLE + NOT_TESTED', value: String(skipped.length) }],
      ['Skipped modules are not passed. NOT_APPLICABLE and NOT_TESTED stay distinct from BLOCKED.'],
      [decisionTable(skipped, 'Skipped modules and reasons', 'No skipped modules were recorded.')]
    )
  );

  subsections.push(
    sub(
      'blocked-modules',
      'Blocked Modules and Reasons',
      blocked.length > 0 ? 'BLOCKED' : 'RECORDED',
      [{ label: 'BLOCKED + REQUIRES_CONFIGURATION', value: String(blocked.length) }],
      ['Failed prerequisites and safety gates are BLOCKED with a reason. They are not silent skips and not PASS.'],
      [decisionTable(blocked, 'Blocked modules and reasons', 'No blocked modules were recorded.')]
    )
  );

  subsections.push(
    sub(
      'execution-dependencies',
      'Execution Dependencies',
      plan?.executionOrder?.length ? 'RECORDED' : 'NOT_TESTED',
      [{ label: 'Execution order', value: plan?.executionOrder?.join(' → ') || NOT_AVAILABLE }],
      [
        validation
          ? `Plan-gated stages selected: ${validation.selectedStageKeys.join(', ') || '(none)'}. Held back: ${
              validation.skippedStages.map((row) => `${row.stageKey}:${row.status}`).join(', ') || '(none)'
            }.`
          : 'plan-validation.json was not present.',
      ]
    )
  );

  subsections.push(
    sub(
      'actual-executed-modules',
      'Actual Executed Modules',
      executed.length > 0 ? 'RECORDED' : 'NOT_TESTED',
      [
        { label: 'Planned', value: String(planned.length) },
        { label: 'Actually executed', value: String(executed.length) },
        { label: 'Planned but not executed', value: String(planned.filter((row) => !row.executed).length) },
      ],
      ['A module is executed only when its orchestrator stage recorded PASS, FAIL, PARTIAL, or RECORDED. SELECTED-in-plan is not execution.'],
      [
        {
          caption: 'Executed modules (stage evidence)',
          headers: ['Module', 'Stage', 'Result'],
          rows: executed.map((row) => [row.id, asText(row.stageKey), row.result]),
          emptyReason: 'No planned module has an executed stage. Nothing was marked tested from the plan alone.',
        },
      ]
    )
  );

  subsections.push(
    sub(
      'module-results',
      'Module Results',
      rows.some((row) => row.result === 'FAIL') ? 'FAIL' : executed.length > 0 ? 'RECORDED' : 'NOT_TESTED',
      [
        { label: 'PASS', value: String(rows.filter((row) => row.result === 'PASS').length) },
        { label: 'FAIL', value: String(rows.filter((row) => row.result === 'FAIL').length) },
        { label: 'WARNING', value: String(rows.filter((row) => row.result === 'WARNING').length) },
        { label: 'BLOCKED', value: String(rows.filter((row) => row.result === 'BLOCKED').length) },
        { label: 'NOT_TESTED', value: String(rows.filter((row) => row.result === 'NOT_TESTED').length) },
        { label: 'NOT_APPLICABLE', value: String(rows.filter((row) => row.result === 'NOT_APPLICABLE').length) },
      ],
      ['PASS requires an executed passing stage. Skipped, blocked, and unknown tests are never counted as passed.'],
      [
        {
          caption: 'Every module: planned vs executed vs result',
          headers: ['Module', 'Plan decision', 'Planned', 'Executed', 'Result', 'Stage'],
          rows: rows.map((row) => [
            row.id,
            row.decision,
            row.planned ? 'yes' : 'no',
            row.executed ? 'yes' : 'no',
            row.result,
            asText(row.stageKey),
          ]),
          emptyReason: 'No module decisions were present.',
        },
      ]
    )
  );

  const uncovered = rows.filter((row) =>
    ['NOT_TESTED', 'NOT_APPLICABLE', 'BLOCKED'].includes(row.result)
  );
  subsections.push(
    sub(
      'coverage-uncovered',
      'Coverage and Uncovered Capabilities',
      'RECORDED',
      [
        { label: 'Uncovered / not-run capabilities', value: String(uncovered.length) },
        { label: 'Coverage note', value: 'Coverage is not pass rate and is not selected-module count.' },
      ],
      ['Uncovered capabilities include NOT_APPLICABLE, NOT_TESTED, and BLOCKED. Selecting a module does not cover it.'],
      [
        {
          caption: 'Uncovered capabilities',
          headers: ['Module', 'Plan decision', 'Result'],
          rows: uncovered.map((row) => [row.id, row.decision, row.result]),
          emptyReason: 'No uncovered capability rows were recorded.',
        },
      ]
    )
  );

  const rawText = JSON.stringify({
    features: classification?.features?.map((row) => row.detail) ?? [],
    reasons: plan?.decisions?.map((row) => row.reason) ?? [],
    refresh: refresh?.reason,
  });
  const audit = auditIntelligenceReporting({
    classification,
    plan,
    refresh,
    discoveryPages: discovery ? discovery.pages?.length ?? 0 : null,
    orchestration,
    stages: [...ctx.stages.values()],
    moduleResults: rows,
    subsectionCount: 15,
    rawText,
  });
  const verdict = verdictFromResults(rows, ctx.qualityGateStatus, ctx.overallStatus);

  subsections.push(
    sub(
      'final-qa-verdict',
      'Final QA Verdict',
      verdict.status,
      [
        { label: 'Verdict', value: verdict.status },
        { label: 'Quality gate', value: asText(ctx.qualityGateStatus || ctx.overallStatus) },
        { label: 'Audit PASS', value: String(audit.passed) },
        { label: 'Audit FAIL', value: String(audit.failed) },
        { label: 'Audit WARNING', value: String(audit.warnings) },
        { label: 'Audit BLOCKED', value: String(audit.blocked) },
      ],
      [verdict.detail, audit.note, 'COMPLETE is not claimed from classification, planning, or this section.'],
      [
        {
          caption: 'Final audit (PASS / FAIL / WARNING / BLOCKED)',
          headers: ['Check', 'Area', 'Status', 'Detail'],
          rows: audit.findings.map((row) => [row.id, row.area, row.status, sanitizeReportText(row.detail)]),
          emptyReason: 'Audit findings were not produced.',
        },
      ]
    )
  );

  const status = sectionStatusFromAudit(audit, true);
  return {
    status,
    dataAvailable: true,
    unavailableReason: '',
    summaryText: sanitizeReportText(
      `Classification ${asText(classification?.primaryType)} (${asText(classification?.confidenceBand)}). Planned ${planned.length}, executed ${executed.length}. Audit PASS ${audit.passed}, FAIL ${audit.failed}, WARNING ${audit.warnings}, BLOCKED ${audit.blocked}. Selected-in-plan is not a test result.`
    ),
    paragraphs: [
      'This section is the website classification and QA strategy view. Detailed suite results follow. Planned modules are not executed modules.',
    ],
    fields: [
      { label: 'Primary type', value: asText(classification?.primaryType) },
      { label: 'Planned modules', value: String(planned.length) },
      { label: 'Executed modules', value: String(executed.length) },
      { label: 'Audit FAIL', value: String(audit.failed) },
      { label: 'Audit WARNING', value: String(audit.warnings) },
      { label: 'Audit BLOCKED', value: String(audit.blocked) },
    ],
    tables: [],
    lists: [],
    limitations: [
      'Classification uses discovery artifacts only.',
      'The strategy plan does not fabricate PASS/FAIL for the website.',
      'Allure, history folders, and existing JSON suite outputs are unchanged by this section.',
    ],
    evidence: [
      {
        kind: 'json',
        label: 'Site classification',
        path: 'reports/intelligence/site-classification.json',
        available: Boolean(classification),
      },
      {
        kind: 'json',
        label: 'Execution plan',
        path: 'reports/intelligence/execution-plan.json',
        available: Boolean(plan),
      },
      {
        kind: 'json',
        label: 'Plan validation',
        path: 'reports/intelligence/plan-validation.json',
        available: Boolean(validation),
      },
    ],
    subsections,
  };
}

export { type IntelligenceReportAudit };
