import { writeJson, readJsonIfExists } from '../discovery/write-json';
import type { ClassifiedFailure } from '../failures/types';
import { PATHS } from '../lib/paths';
import path from 'path';
import { planRecovery } from './plan';
import { proposeSelectors, type ProposalElement } from './selector-proposal';
import type { RecoveryPlan, RecoveryReport } from './types';

export function recoveryFilePath(): string {
  return path.join(PATHS.reports.failures, 'recovery.json');
}

export function buildRecoveryReport(failures: ClassifiedFailure[], elements: ProposalElement[] = []): RecoveryReport {
  const plans: RecoveryPlan[] = failures.map((row) => {
    const planned = planRecovery({
      id: row.id,
      testId: row.testId,
      classification: row.classification,
      excerpt: row.evidenceExcerpt,
      authBlocked: /protected testing is blocked|credentials were not supplied/i.test(row.evidenceExcerpt),
      manualGate: /captcha|mfa|manual authentication/i.test(row.evidenceExcerpt),
    });
    if (planned.strategy === 'propose-selector') {
      const locatorMatch = row.evidenceExcerpt.match(/locator\(['"]([^'"]+)['"]\)/i);
      const urlMatch = row.evidenceExcerpt.match(/https?:\/\/[^\s)]+/i);
      planned.selectorProposal = proposeSelectors({
        pageUrl: urlMatch?.[0] ?? null,
        failedLocator: locatorMatch?.[1] ?? null,
        elements,
      });
    }
    return planned;
  });
  return {
    generatedAt: new Date().toISOString(),
    note: 'Original FAIL is unchanged. Selector proposals are not written into pages/. A recovery pass is not a first-attempt pass.',
    plans,
  };
}

export function writeRecoveryReport(report: RecoveryReport): void {
  writeJson(recoveryFilePath(), report);
}

export function recordAttempt(
  plan: RecoveryPlan,
  outcome: RecoveryPlan['attempts'][number]['outcome'],
  detail: string
): RecoveryPlan {
  if (plan.attempts.length >= plan.maxAttempts) {
    return {
      ...plan,
      originalStatus: 'FAIL',
      attempts: [
        ...plan.attempts,
        {
          index: plan.attempts.length + 1,
          strategy: plan.strategy,
          outcome: 'rejected',
          detail: 'Duplicate recovery attempt rejected.',
        },
      ],
    };
  }
  const attempts = [
    ...plan.attempts,
    { index: plan.attempts.length + 1, strategy: plan.strategy, outcome, detail },
  ];
  const finalStatus =
    outcome === 'passed' ? 'RECOVERED_AFTER_FAILURE' : outcome === 'failed' ? 'RECOVERY_FAILED' : 'NOT_RETRIED';
  return { ...plan, attempts, finalStatus, originalStatus: 'FAIL' };
}

export function applyRetestResults(
  report: RecoveryReport,
  results: Array<{ id: string; retestStatus: string }>
): RecoveryReport {
  const byId = new Map(results.map((row) => [row.id, row.retestStatus]));
  return {
    ...report,
    plans: report.plans.map((plan) => {
      if (!plan.retryAllowed || plan.attempts.length > 0) return plan;
      const status = byId.get(plan.failureId);
      if (status === 'PASS') return recordAttempt(plan, 'passed', 'Retest passed. Original attempt remains FAIL.');
      if (status === 'FAIL') return recordAttempt(plan, 'failed', 'Retest failed. Original FAIL retained.');
      return plan;
    }),
  };
}

export function readRecoveryReport(): RecoveryReport | null {
  return readJsonIfExists<RecoveryReport>(recoveryFilePath());
}

/** Ids that must not be executed again by retest. */
export function blockedRecoveryIds(report: RecoveryReport | null): Map<string, string> {
  const blocked = new Map<string, string>();
  if (!report) return blocked;
  for (const plan of report.plans) {
    if (!plan.retryAllowed) blocked.set(plan.failureId, plan.reason);
  }
  return blocked;
}
