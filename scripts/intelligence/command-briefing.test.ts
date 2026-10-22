import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  QA_ALL_COMMAND_CONTRACT,
  QA_ALL_SINGLE_COMMAND,
  formatClassificationExplanation,
  formatModuleSelectionBriefing,
  formatQaAllCommandContract,
  formatQaAllIntelligenceBriefing,
} from './command-briefing';
import { planQaStrategy } from './plan-execution';
import { QA_STRATEGY_PLAN_SCHEMA } from './plan-execution-types';
import { SITE_CLASSIFICATION_LIMITATIONS, SITE_CLASSIFICATION_SCHEMA } from './site-classification-types';
import type { SiteClassification } from './site-classification-types';

const NOW = '2026-10-09T21:30:00.000Z';

function site(partial: Partial<SiteClassification> & Pick<SiteClassification, 'primaryType'>): SiteClassification {
  return {
    schema: SITE_CLASSIFICATION_SCHEMA,
    version: 1,
    generatedAt: NOW,
    seedUrl: 'https://example.test/',
    method: 'deterministic-rules',
    aiUsed: false,
    aiStatus: 'NOT_TESTED',
    secondaryTypes: [],
    confidence: partial.primaryType === 'UNKNOWN' ? 0 : 0.84,
    confidenceBand: partial.primaryType === 'UNKNOWN' ? 'none' : 'high',
    alternatives: [
      {
        type: 'ECOMMERCE',
        score: 0.84,
        observedGroups: 3,
        inferredGroups: 0,
        evidenceIds: ['price-observed'],
        reason: 'Needs price evidence plus cart/checkout or product-card corroboration. Checkout ≠ payments.',
      },
    ],
    features: [],
    uncertainty: [],
    limitations: [...SITE_CLASSIFICATION_LIMITATIONS],
    completeness: 'COMPLETE',
    ...partial,
  };
}

describe('qa:all command briefing', () => {
  it('keeps the single-command contract and does not invent missing artifacts', () => {
    assert.equal(QA_ALL_SINGLE_COMMAND, 'npm run qa:all -- --url "<url>"');
    assert.match(QA_ALL_COMMAND_CONTRACT, /Determine the website type/);
    assert.match(QA_ALL_COMMAND_CONTRACT, /explain the classification/);
    assert.match(QA_ALL_COMMAND_CONTRACT, /select applicable modules/);
    assert.match(QA_ALL_COMMAND_CONTRACT, /execute only permitted tests/);
    assert.match(QA_ALL_COMMAND_CONTRACT, /not tested and why/);
    const missing = formatQaAllIntelligenceBriefing({ classification: null, plan: null });
    assert.match(missing, /were not present/);
    assert.match(missing, /Intelligence PASS is not a website PASS/);
    assert.match(formatQaAllCommandContract(), /SELECTED means planned/);
  });

  it('explains ecommerce classification and does not list payment as selected', () => {
    const classification = site({
      primaryType: 'ECOMMERCE',
      features: [
        { id: 'cards', feature: 'product_cards', status: 'OBSERVED', detail: 'cards', sources: [] },
        { id: 'pay', feature: 'payment_processing_active', status: 'NOT_FOUND', detail: 'no pay', sources: [] },
      ],
    });
    const plan = planQaStrategy({
      classification,
      now: NOW,
      websiteUrlPresent: true,
      discoveryArtifactsPresent: true,
      authorizePayments: false,
    });
    assert.equal(plan.schema, QA_STRATEGY_PLAN_SCHEMA);
    const text = formatQaAllIntelligenceBriefing({ classification, plan });
    assert.match(text, /Website type:\s+ECOMMERCE/);
    assert.match(text, /Checkout ≠ payments|price evidence/i);
    assert.match(text, /Observed capabilities:.*product_cards/);
    assert.match(text, /payment-sandbox \[(NOT_APPLICABLE|NOT_TESTED|BLOCKED)\]/);
    assert.doesNotMatch(text, /Selected \(planned, not executed\):.*payment-sandbox/);
  });

  it('explains a corporate portal and keeps authentication selected', () => {
    const classification = site({
      primaryType: 'CORPORATE_INFORMATIONAL',
      alternatives: [
        {
          type: 'CORPORATE_INFORMATIONAL',
          score: 0.7,
          observedGroups: 2,
          inferredGroups: 0,
          evidenceIds: ['corporate-nav-observed'],
          reason: 'Needs about/contact/services cluster. A login page is not site-wide auth.',
        },
      ],
      features: [
        { id: 'login', feature: 'login_form', status: 'OBSERVED', detail: 'login', sources: ['/login'] },
        { id: 'dash', feature: 'dashboard_account', status: 'OBSERVED', detail: 'portal', sources: ['/account'] },
      ],
    });
    const plan = planQaStrategy({
      classification,
      now: NOW,
      websiteUrlPresent: true,
      discoveryArtifactsPresent: true,
      credentialsPresent: true,
    });
    const text = formatQaAllIntelligenceBriefing({
      classification,
      plan,
      stages: [{ key: 'e2e', status: 'NOT_EXECUTED', reason: 'not run in this fixture' }],
    });
    assert.match(formatClassificationExplanation(classification), /CORPORATE_INFORMATIONAL/);
    assert.match(formatModuleSelectionBriefing(plan), /authentication/);
    assert.match(text, /authentication/);
    assert.match(text, /Selected \(planned, not executed\):.*authentication/);
    assert.match(text, /no matching executed stage — not treated as tested|e2e NOT_EXECUTED/);
  });

  it('does not throw when leftover classification or plan JSON is incomplete', () => {
    const partialClassification = { primaryType: 'UNKNOWN' } as unknown as SiteClassification;
    const partialPlan = { decisions: [] } as unknown as ReturnType<typeof planQaStrategy>;
    const text = formatQaAllIntelligenceBriefing({
      classification: partialClassification,
      plan: partialPlan,
      stages: [{ key: 'e2e', status: 'NOT_EXECUTED' }],
    });
    assert.match(text, /Website type:\s+UNKNOWN/);
    assert.match(text, /were not invented|Selected \(planned, not executed\)/);
    assert.doesNotMatch(text, /Selected \(planned, not executed\):.*payment-sandbox/);
  });
});
