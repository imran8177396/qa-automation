import type { AuthenticationOrchestrationRecord } from '../orchestrator/authentication-integration';
import type { ClassificationRefresh } from './classification-refresh';
import type { QaStrategyPlan } from './plan-execution-types';
import { observedFeatureNames, type SiteClassification } from './site-classification-types';

export const INTELLIGENCE_REPORT_AUDIT_IDS = [
  'false-classification',
  'missing-evidence',
  'duplicate-module-execution',
  'unsafe-actions',
  'stale-execution-plan',
  'broken-public-website-workflows',
  'broken-authentication-integration',
  'false-coverage',
  'secret-leakage',
  'incorrect-module-statuses',
  'reporting-regressions',
] as const;

export type IntelligenceAuditStatus = 'PASS' | 'FAIL' | 'WARNING' | 'BLOCKED';

export interface IntelligenceAuditFinding {
  id: (typeof INTELLIGENCE_REPORT_AUDIT_IDS)[number];
  area: string;
  status: IntelligenceAuditStatus;
  detail: string;
}

export interface ModuleExecutionRow {
  id: string;
  decision: string;
  planned: boolean;
  executed: boolean;
  result: string;
  safety: string;
  stageKey: string | null;
}

export interface IntelligenceReportAudit {
  generatedAt: string;
  findings: IntelligenceAuditFinding[];
  passed: number;
  failed: number;
  warnings: number;
  blocked: number;
  note: string;
}

export interface IntelligenceAuditInput {
  classification: SiteClassification | null;
  plan: QaStrategyPlan | null;
  refresh: ClassificationRefresh | null;
  discoveryPages: number | null;
  orchestration: AuthenticationOrchestrationRecord | null;
  stages: Array<{ key?: string; status?: string }>;
  moduleResults: ModuleExecutionRow[];
  subsectionCount: number;
  rawText?: string;
  now?: string;
}

const SECRET_HINT = /password\s*[=:]|token\s*[=:]|cookie\s*[=:]|[a-z0-9._%+-]+:[^@\s/]+@/i;

function finding(
  id: IntelligenceAuditFinding['id'],
  area: string,
  status: IntelligenceAuditStatus,
  detail: string
): IntelligenceAuditFinding {
  return { id, area, status, detail };
}

export function auditIntelligenceReporting(input: IntelligenceAuditInput): IntelligenceReportAudit {
  const findings: IntelligenceAuditFinding[] = [];
  const classification = input.classification;
  const plan = input.plan;
  const observed = observedFeatureNames(classification);

  if (!classification) {
    findings.push(
      finding(
        'false-classification',
        'Classification',
        'BLOCKED',
        'site-classification.json was not present. A website type was not invented.'
      )
    );
  } else if (classification.primaryType === 'UNKNOWN' || classification.primaryType === 'HYBRID') {
    findings.push(
      finding(
        'false-classification',
        'Classification',
        'PASS',
        `Primary type ${classification.primaryType} is recorded from evidence rules. Domain/title-only claims were not used.`
      )
    );
  } else if (observed.length === 0 || classification.completeness === 'MISSING') {
    findings.push(
      finding(
        'false-classification',
        'Classification',
        'FAIL',
        `Primary type ${classification.primaryType} has no OBSERVED feature evidence (completeness ${classification.completeness}).`
      )
    );
  } else {
    findings.push(
      finding(
        'false-classification',
        'Classification',
        'PASS',
        `Primary type ${classification.primaryType} is backed by OBSERVED features: ${observed.join(', ')}.`
      )
    );
  }

  const missingEvidence = (plan?.decisions ?? []).filter((row) => !row.reason || row.evidenceRefs.length === 0);
  findings.push(
    missingEvidence.length > 0
      ? finding(
          'missing-evidence',
          'Planning',
          'FAIL',
          `Module decisions missing a reason or evidence reference: ${missingEvidence.map((row) => row.id).join(', ')}.`
        )
      : finding(
          'missing-evidence',
          'Planning',
          plan ? 'PASS' : 'BLOCKED',
          plan
            ? 'Every module-selection decision has a reason and evidence reference.'
            : 'execution-plan.json was not present. Evidence rows were not invented.'
        )
  );

  const stageKeys = input.stages.map((row) => row.key).filter((key): key is string => Boolean(key));
  const duplicates = stageKeys.filter((key, index) => stageKeys.indexOf(key) !== index);
  findings.push(
    duplicates.length > 0
      ? finding(
          'duplicate-module-execution',
          'Execution',
          'FAIL',
          `Orchestrator stage keys appeared more than once: ${[...new Set(duplicates)].join(', ')}.`
        )
      : finding(
          'duplicate-module-execution',
          'Execution',
          'PASS',
          'No duplicate orchestrator stage keys. Modules that share a stageKey are one spawn, not two runs.'
        )
  );

  const unsafe = input.moduleResults.filter(
    (row) => row.planned && (row.safety === 'destructive-forbidden' || row.safety === 'authorize-heavy')
  );
  findings.push(
    unsafe.length > 0
      ? finding(
          'unsafe-actions',
          'Safety',
          'FAIL',
          `Selected modules are not allowed to run destructive or heavy profiles: ${unsafe.map((row) => row.id).join(', ')}.`
        )
      : finding(
          'unsafe-actions',
          'Safety',
          'PASS',
          'No selected module has destructive-forbidden or authorize-heavy safety. Live purchases and heavy load stay gated.'
        )
  );

  if (!plan || !classification) {
    findings.push(
      finding(
        'stale-execution-plan',
        'Planning',
        plan || classification ? 'WARNING' : 'BLOCKED',
        'Final classification and/or execution plan is missing, so staleness cannot be fully compared.'
      )
    );
  } else if (
    Date.parse(plan.generatedAt) < Date.parse(classification.generatedAt) ||
    plan.classification.primaryType !== classification.primaryType
  ) {
    findings.push(
      finding(
        'stale-execution-plan',
        'Planning',
        'FAIL',
        `Execution plan (${plan.generatedAt}, ${plan.classification.primaryType}) does not match current classification (${classification.generatedAt}, ${classification.primaryType}).`
      )
    );
  } else if (input.refresh?.updated) {
    findings.push(
      finding(
        'stale-execution-plan',
        'Planning',
        'PASS',
        input.refresh.reason || 'Classification changed after the public pass and the plan was regenerated.'
      )
    );
  } else {
    findings.push(
      finding('stale-execution-plan', 'Planning', 'PASS', 'Execution plan matches the current classification timestamp and type.')
    );
  }

  if (input.discoveryPages == null) {
    findings.push(
      finding(
        'broken-public-website-workflows',
        'Discovery',
        'BLOCKED',
        'Discovery artifacts were not present. Public-page workflows were not invented.'
      )
    );
  } else if (input.discoveryPages <= 0) {
    findings.push(
      finding(
        'broken-public-website-workflows',
        'Discovery',
        'FAIL',
        'Discovery recorded zero pages. Public website workflows have no evidence.'
      )
    );
  } else {
    findings.push(
      finding(
        'broken-public-website-workflows',
        'Discovery',
        'PASS',
        `Public discovery recorded ${input.discoveryPages} page(s).`
      )
    );
  }

  const loginObserved = classification?.features.some(
    (row) => row.feature === 'login_form' && row.status === 'OBSERVED'
  );
  if (loginObserved && !input.orchestration) {
    findings.push(
      finding(
        'broken-authentication-integration',
        'Authentication',
        'WARNING',
        'A login form was OBSERVED but authentication-orchestration.json is missing.'
      )
    );
  } else if (input.orchestration?.protectedTesting.status === 'BLOCKED') {
    findings.push(
      finding(
        'broken-authentication-integration',
        'Authentication',
        'BLOCKED',
        input.orchestration.protectedTesting.reason || 'Protected testing is BLOCKED. Public testing may still continue.'
      )
    );
  } else {
    findings.push(
      finding(
        'broken-authentication-integration',
        'Authentication',
        'PASS',
        loginObserved
          ? 'Login evidence and authentication orchestration are both present.'
          : 'No login form was OBSERVED. Public-page testing is not blocked by missing credentials.'
      )
    );
  }

  const falseCoverage = input.moduleResults.filter((row) => row.result === 'PASS' && !row.executed);
  findings.push(
    falseCoverage.length > 0
      ? finding(
          'false-coverage',
          'Coverage',
          'FAIL',
          `Modules reported PASS without an executed stage: ${falseCoverage.map((row) => row.id).join(', ')}.`
        )
      : finding(
          'false-coverage',
          'Coverage',
          'PASS',
          'No module is marked PASS from plan selection alone. Skipped, blocked, and unknown rows are not treated as passed.'
        )
  );

  const raw = input.rawText ?? '';
  findings.push(
    SECRET_HINT.test(raw)
      ? finding(
          'secret-leakage',
          'Secrets',
          'FAIL',
          'Possible secret material appears in classification/plan text (password=, token=, or userinfo URL).'
        )
      : finding(
          'secret-leakage',
          'Secrets',
          'PASS',
          'No password=, token=, or userinfo URL pattern was found in the scanned artifacts.'
        )
  );

  const badStatus = input.moduleResults.filter((row) => {
    if (row.result === 'PASS' && (!row.executed || row.decision !== 'SELECTED')) return true;
    if (
      (row.decision === 'NOT_APPLICABLE' || row.decision === 'NOT_TESTED' || row.decision === 'BLOCKED') &&
      row.result === 'PASS'
    ) {
      return true;
    }
    return false;
  });
  findings.push(
    badStatus.length > 0
      ? finding(
          'incorrect-module-statuses',
          'Statuses',
          'FAIL',
          `Incorrect module result mapping: ${badStatus.map((row) => `${row.id}:${row.decision}→${row.result}`).join(', ')}.`
        )
      : finding(
          'incorrect-module-statuses',
          'Statuses',
          'PASS',
          'Planned/skipped/blocked/unknown modules are not remapped to PASS.'
        )
  );

  findings.push(
    input.subsectionCount === 15
      ? finding(
          'reporting-regressions',
          'Reporting',
          'PASS',
          'Website intelligence section has the required 15 subsections before detailed test results.'
        )
      : finding(
          'reporting-regressions',
          'Reporting',
          'FAIL',
          `Expected 15 intelligence subsections, found ${input.subsectionCount}.`
        )
  );

  const passed = findings.filter((row) => row.status === 'PASS').length;
  const failed = findings.filter((row) => row.status === 'FAIL').length;
  const warnings = findings.filter((row) => row.status === 'WARNING').length;
  const blocked = findings.filter((row) => row.status === 'BLOCKED').length;

  return {
    generatedAt: input.now ?? new Date().toISOString(),
    findings,
    passed,
    failed,
    warnings,
    blocked,
    note: 'Audit statuses are PASS, FAIL, WARNING, or BLOCKED. WARNING and BLOCKED are never treated as PASS. This audit does not invent website test results.',
  };
}

export function moduleResultFromPlanAndStage(input: {
  decision: string;
  safety: string;
  stageKey: string | null;
  stageStatus?: string;
}): { planned: boolean; executed: boolean; result: string } {
  const decision = input.decision;
  const stage = (input.stageStatus ?? '').toUpperCase();
  const executed = stage === 'PASS' || stage === 'FAIL' || stage === 'PARTIAL' || stage === 'RECORDED';

  if (decision === 'NOT_APPLICABLE') {
    return { planned: false, executed: false, result: 'NOT_APPLICABLE' };
  }
  if (decision === 'NOT_TESTED') {
    return { planned: false, executed: false, result: 'NOT_TESTED' };
  }
  if (decision === 'BLOCKED' || decision === 'REQUIRES_CONFIGURATION') {
    return { planned: false, executed: false, result: 'BLOCKED' };
  }
  if (decision !== 'SELECTED') {
    return { planned: false, executed: false, result: 'NOT_TESTED' };
  }
  if (!input.stageKey || !stage) {
    return { planned: true, executed: false, result: 'NOT_TESTED' };
  }
  if (stage === 'BLOCKED' || stage === 'REQUIRES_CONFIGURATION') {
    return { planned: true, executed: false, result: 'BLOCKED' };
  }
  if (stage === 'NOT_EXECUTED' || stage === 'NOT_TESTED') {
    return { planned: true, executed: false, result: 'NOT_TESTED' };
  }
  if (stage === 'PASS') {
    return { planned: true, executed: true, result: 'PASS' };
  }
  if (stage === 'FAIL' || stage === 'PARTIAL' || stage === 'INVALID' || stage === 'ERROR') {
    return { planned: true, executed: true, result: 'FAIL' };
  }
  if (stage === 'RECORDED') {
    return { planned: true, executed: true, result: 'RECORDED' };
  }
  return { planned: true, executed: executed, result: executed ? stage : 'NOT_TESTED' };
}
