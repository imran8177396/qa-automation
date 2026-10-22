import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { QaStrategyPlan } from './plan-execution-types';
import { QA_STRATEGY_PLAN_SCHEMA } from './plan-execution-types';
import { planQaStrategy } from './plan-execution';
import {
  NEVER_PLAN_SKIP_STAGE_KEYS,
  decisionPolicyViolations,
  discardLeftoverExecutionPlan,
  isUsableExecutionPlan,
  planSkipReasonForStage,
  resolveStagePlanSkip,
  validatePlanForExecution,
} from './orchestrator-bridge';
import { SITE_CLASSIFICATION_LIMITATIONS, SITE_CLASSIFICATION_SCHEMA } from './site-classification-types';
import type { SiteClassification } from './site-classification-types';

const NOW = '2026-10-09T20:00:00.000Z';

function site(partial: Partial<SiteClassification> = {}): SiteClassification {
  return {
    schema: SITE_CLASSIFICATION_SCHEMA,
    version: 1,
    generatedAt: NOW,
    seedUrl: 'https://example.test/',
    method: 'deterministic-rules',
    aiUsed: false,
    aiStatus: 'NOT_TESTED',
    primaryType: 'UNKNOWN',
    secondaryTypes: [],
    confidence: 0,
    confidenceBand: 'none',
    alternatives: [],
    features: [],
    uncertainty: ['uncertain'],
    limitations: [...SITE_CLASSIFICATION_LIMITATIONS],
    completeness: 'COMPLETE',
    ...partial,
  };
}

function planFor(classification: SiteClassification, extra = {}): QaStrategyPlan {
  return planQaStrategy({
    classification,
    now: NOW,
    websiteUrlPresent: true,
    apiUrlPresent: false,
    credentialsPresent: false,
    authorizeHeavy: false,
    authorizePayments: false,
    documentedWorkflows: false,
    discoveryArtifactsPresent: true,
    ...extra,
  });
}

describe('orchestrator plan bridge', () => {
  it('never plan-skips safety, coverage, or reporting stages', () => {
    const plan = planFor(site());
    for (const key of NEVER_PLAN_SKIP_STAGE_KEYS) {
      assert.equal(resolveStagePlanSkip(key, plan), null, key);
    }
    assert.equal(plan.schema, QA_STRATEGY_PLAN_SCHEMA);
  });

  it('runs baseline execute stages for UNKNOWN and records api/workflows as not selected', () => {
    const plan = planFor(site());
    assert.equal(resolveStagePlanSkip('e2e', plan), null);
    assert.equal(resolveStagePlanSkip('seo', plan), null);
    assert.equal(resolveStagePlanSkip('content', plan), null);
    const api = resolveStagePlanSkip('api', plan);
    assert.ok(api);
    assert.equal(api.status, 'NOT_EXECUTED');
    assert.match(api.reason, /NOT_APPLICABLE|NOT_TESTED|uncertain/i);
    const workflows = resolveStagePlanSkip('workflows', plan);
    assert.ok(workflows);
    assert.match(workflows.reason, /NOT_APPLICABLE|NOT_TESTED|uncertain|workflow/i);
  });

  it('marks failed API prerequisites as BLOCKED / REQUIRES_CONFIGURATION, not a silent skip', () => {
    const plan = planFor(
      site({
        primaryType: 'SAAS_WEB_APPLICATION',
        confidence: 0.84,
        confidenceBand: 'high',
        features: [
          {
            id: 'api-observed',
            feature: 'observable_network_api',
            status: 'OBSERVED',
            detail: 'xhr',
            sources: ['/api/me'],
          },
        ],
      }),
      { apiUrlPresent: false }
    );
    const api = resolveStagePlanSkip('api', plan);
    assert.ok(api);
    assert.equal(api.status, 'BLOCKED');
    assert.match(api.reason, /API|prerequisite|configuration|documented/i);
    assert.match(planSkipReasonForStage('api', plan) ?? '', /^BLOCKED/);
  });

  it('runs a shared stage once when any mapped module is SELECTED (no duplicate spawn)', () => {
    const plan = planFor(
      site({
        primaryType: 'SAAS_WEB_APPLICATION',
        confidence: 0.84,
        confidenceBand: 'high',
        features: [
          {
            id: 'login',
            feature: 'login_form',
            status: 'OBSERVED',
            detail: 'login',
            sources: ['/login'],
          },
        ],
      }),
      { documentedWorkflows: true, apiUrlPresent: false }
    );
    assert.equal(resolveStagePlanSkip('workflows', plan), null);
    const validation = validatePlanForExecution({ plan, now: NOW });
    assert.ok(validation.selectedStageKeys.includes('e2e'));
    assert.ok(validation.selectedStageKeys.includes('workflows'));
    assert.equal(validation.skippedStages.filter((row) => row.stageKey === 'workflows').length, 0);
  });

  it('returns null when no plan exists so qa:all stays compatible', () => {
    assert.equal(resolveStagePlanSkip('api', null), null);
    assert.equal(planSkipReasonForStage('api', null), null);
  });

  it('treats a malformed leftover plan as missing so skip() cannot abort the pipeline', () => {
    const malformed = { schema: 'qa-strategy-plan/v1' } as unknown as QaStrategyPlan;
    assert.equal(resolveStagePlanSkip('api', malformed), null);
    assert.equal(planSkipReasonForStage('api', malformed), null);
    assert.deepEqual(decisionPolicyViolations(malformed), []);
    assert.equal(resolveStagePlanSkip('api', { decisions: null } as unknown as QaStrategyPlan), null);
    assert.equal(isUsableExecutionPlan(malformed), false);
  });

  it('discards a previous-run leftover plan and keeps a plan written after this execution started', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-plan-'));
    const file = path.join(dir, 'execution-plan.json');
    const startedAt = '2026-10-10T13:00:00.000+05:00';
    fs.writeFileSync(
      file,
      JSON.stringify({ schema: QA_STRATEGY_PLAN_SCHEMA, generatedAt: '2026-10-09T00:00:00.000Z', decisions: [] })
    );
    assert.equal(discardLeftoverExecutionPlan(startedAt, file), true);
    assert.equal(fs.existsSync(file), false);

    fs.writeFileSync(
      file,
      JSON.stringify({ schema: QA_STRATEGY_PLAN_SCHEMA, generatedAt: '2026-10-10T08:10:00.000Z', decisions: [] })
    );
    assert.equal(discardLeftoverExecutionPlan(startedAt, file), false);
    assert.equal(fs.existsSync(file), true);
  });

  it('does not treat ecommerce classification as permission to run payment stages', () => {
    const plan = planFor(
      site({
        primaryType: 'ECOMMERCE',
        confidence: 0.84,
        confidenceBand: 'high',
        features: [
          {
            id: 'cards',
            feature: 'product_cards',
            status: 'OBSERVED',
            detail: 'cards',
            sources: ['/products'],
          },
          {
            id: 'pay-absent',
            feature: 'payment_processing_active',
            status: 'NOT_FOUND',
            detail: 'no payment',
            sources: [],
          },
        ],
      })
    );
    assert.notEqual(plan.decisions.find((row) => row.id === 'payment-sandbox')?.decision, 'SELECTED');
    assert.equal(decisionPolicyViolations(plan).length, 0);
    assert.equal(resolveStagePlanSkip('e2e', plan), null);
    assert.match(validatePlanForExecution({ plan, now: NOW }).note, /classification determines which tests are relevant/i);
  });

  it('keeps public and auth-capable stages runnable for a corporate site with an observed portal', () => {
    const plan = planFor(
      site({
        primaryType: 'CORPORATE_INFORMATIONAL',
        confidence: 0.7,
        confidenceBand: 'medium',
        features: [
          {
            id: 'login',
            feature: 'login_form',
            status: 'OBSERVED',
            detail: 'login',
            sources: ['/login'],
          },
          {
            id: 'dash',
            feature: 'dashboard_account',
            status: 'OBSERVED',
            detail: 'portal',
            sources: ['/account'],
          },
        ],
      }),
      { credentialsPresent: true }
    );
    assert.equal(plan.decisions.find((row) => row.id === 'authentication')?.decision, 'SELECTED');
    assert.equal(plan.decisions.find((row) => row.id === 'session-lifecycle')?.decision, 'SELECTED');
    assert.equal(resolveStagePlanSkip('e2e', plan), null);
    assert.equal(resolveStagePlanSkip('seo', plan), null);
    assert.equal(decisionPolicyViolations(plan).length, 0);
  });
});
