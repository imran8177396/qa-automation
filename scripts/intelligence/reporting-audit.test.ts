import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { QA_STRATEGY_PLAN_SCHEMA } from './plan-execution-types';
import type { QaStrategyPlan } from './plan-execution-types';
import { SITE_CLASSIFICATION_LIMITATIONS, SITE_CLASSIFICATION_SCHEMA } from './site-classification-types';
import type { SiteClassification } from './site-classification-types';
import { auditIntelligenceReporting, moduleResultFromPlanAndStage } from './reporting-audit';

const NOW = '2026-10-09T21:00:00.000Z';

function classification(partial: Partial<SiteClassification> = {}): SiteClassification {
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
    uncertainty: [],
    limitations: [...SITE_CLASSIFICATION_LIMITATIONS],
    completeness: 'COMPLETE',
    ...partial,
  };
}

function plan(partial: Partial<QaStrategyPlan> = {}): QaStrategyPlan {
  return {
    schema: QA_STRATEGY_PLAN_SCHEMA,
    version: 1,
    generatedAt: NOW,
    classification: {
      primaryType: 'UNKNOWN',
      secondaryTypes: [],
      confidence: 0,
      confidenceBand: 'none',
      completeness: 'COMPLETE',
    },
    selected: [],
    notApplicable: [],
    notTested: [],
    blocked: [],
    requiresConfiguration: [],
    decisions: [
      {
        id: 'functional-ui',
        purpose: 'ui',
        kind: 'baseline',
        decision: 'SELECTED',
        reason: 'baseline',
        evidenceRefs: ['classification:UNKNOWN'],
        prerequisites: [],
        npmScript: 'npm run test:ui',
        stageKey: 'e2e',
        riskLevel: 'low',
        safety: 'read-only',
        outputContract: 'reports/playwright',
        implemented: true,
      },
    ],
    executionOrder: ['functional-ui'],
    safetyRestrictions: [],
    unresolvedUncertainties: [],
    note: 'not results',
    ...partial,
  };
}

describe('moduleResultFromPlanAndStage', () => {
  it('does not treat SELECTED as tested when the stage did not run', () => {
    const row = moduleResultFromPlanAndStage({
      decision: 'SELECTED',
      safety: 'read-only',
      stageKey: 'e2e',
      stageStatus: 'NOT_EXECUTED',
    });
    assert.equal(row.planned, true);
    assert.equal(row.executed, false);
    assert.equal(row.result, 'NOT_TESTED');
  });

  it('does not treat BLOCKED or NOT_APPLICABLE as PASS', () => {
    assert.equal(
      moduleResultFromPlanAndStage({
        decision: 'BLOCKED',
        safety: 'destructive-forbidden',
        stageKey: 'api',
        stageStatus: 'BLOCKED',
      }).result,
      'BLOCKED'
    );
    assert.equal(
      moduleResultFromPlanAndStage({
        decision: 'NOT_APPLICABLE',
        safety: 'read-only',
        stageKey: 'api',
        stageStatus: undefined,
      }).result,
      'NOT_APPLICABLE'
    );
  });

  it('records PASS only after an executed passing stage', () => {
    const row = moduleResultFromPlanAndStage({
      decision: 'SELECTED',
      safety: 'read-only',
      stageKey: 'seo',
      stageStatus: 'PASS',
    });
    assert.equal(row.executed, true);
    assert.equal(row.result, 'PASS');
  });
});

describe('auditIntelligenceReporting', () => {
  it('separates PASS, FAIL, WARNING, and BLOCKED and rejects false coverage', () => {
    const audit = auditIntelligenceReporting({
      classification: classification(),
      plan: plan(),
      refresh: { compared: true, updated: false, previousPrimaryType: 'UNKNOWN', currentPrimaryType: 'UNKNOWN', newObservedFeatures: [], removedObservedFeatures: [], reason: 'unchanged' },
      discoveryPages: 3,
      orchestration: null,
      stages: [{ key: 'e2e', status: 'NOT_EXECUTED' }],
      moduleResults: [
        {
          id: 'functional-ui',
          decision: 'SELECTED',
          planned: true,
          executed: false,
          result: 'NOT_TESTED',
          safety: 'read-only',
          stageKey: 'e2e',
        },
      ],
      subsectionCount: 15,
      rawText: 'no secrets',
      now: NOW,
    });
    assert.equal(audit.findings.length, 11);
    assert.equal(audit.failed, 0);
    assert.ok(audit.passed > 0);
    assert.equal(audit.findings.find((row) => row.id === 'false-coverage')?.status, 'PASS');
    assert.doesNotMatch(audit.findings.map((row) => row.status).join(','), /^(PASS,)+$/);
  });

  it('fails when a planned module is reported PASS without execution', () => {
    const audit = auditIntelligenceReporting({
      classification: classification({
        primaryType: 'ECOMMERCE',
        confidence: 0.8,
        confidenceBand: 'high',
        features: [],
        completeness: 'MISSING',
      }),
      plan: plan({ generatedAt: '2026-10-09T20:00:00.000Z' }),
      refresh: null,
      discoveryPages: 0,
      orchestration: null,
      stages: [
        { key: 'e2e', status: 'PASS' },
        { key: 'e2e', status: 'PASS' },
      ],
      moduleResults: [
        {
          id: 'cart',
          decision: 'SELECTED',
          planned: true,
          executed: false,
          result: 'PASS',
          safety: 'destructive-forbidden',
          stageKey: null,
        },
      ],
      subsectionCount: 10,
      rawText: 'password=supersecret',
      now: NOW,
    });
    assert.equal(audit.findings.find((row) => row.id === 'false-classification')?.status, 'FAIL');
    assert.equal(audit.findings.find((row) => row.id === 'false-coverage')?.status, 'FAIL');
    assert.equal(audit.findings.find((row) => row.id === 'unsafe-actions')?.status, 'FAIL');
    assert.equal(audit.findings.find((row) => row.id === 'secret-leakage')?.status, 'FAIL');
    assert.equal(audit.findings.find((row) => row.id === 'duplicate-module-execution')?.status, 'FAIL');
    assert.equal(audit.findings.find((row) => row.id === 'reporting-regressions')?.status, 'FAIL');
    assert.ok(audit.failed >= 5);
  });
});
