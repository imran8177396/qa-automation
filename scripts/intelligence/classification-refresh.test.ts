import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { diffClassifications } from './classification-refresh';
import { planQaStrategy } from './plan-execution';
import { resolveStagePlanSkip } from './orchestrator-bridge';
import { SITE_CLASSIFICATION_LIMITATIONS, SITE_CLASSIFICATION_SCHEMA } from './site-classification-types';
import type { ClassificationEvidence, SiteClassification } from './site-classification-types';

const NOW = '2026-10-09T20:05:00.000Z';

function feat(id: string, feature: string, status: ClassificationEvidence['status']): ClassificationEvidence {
  return { id, feature, status, detail: feature, sources: [] };
}

function site(partial: Partial<SiteClassification>): SiteClassification {
  return {
    schema: SITE_CLASSIFICATION_SCHEMA,
    version: 1,
    generatedAt: NOW,
    seedUrl: 'https://app.test/',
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

describe('classification refresh', () => {
  it('does not treat a missing public classification as a stale-plan update', () => {
    const current = site({ primaryType: 'CORPORATE_INFORMATIONAL', confidence: 0.56, confidenceBand: 'medium' });
    const refresh = diffClassifications(null, current);
    assert.equal(refresh.compared, false);
    assert.equal(refresh.updated, false);
  });

  it('regenerates the plan when authenticated discovery adds OBSERVED capabilities', () => {
    const publicOnly = site({
      primaryType: 'UNKNOWN',
      features: [feat('login-absent', 'login_form', 'NOT_FOUND'), feat('dash-absent', 'dashboard_account', 'NOT_FOUND')],
    });
    const afterAuth = site({
      primaryType: 'SAAS_WEB_APPLICATION',
      confidence: 0.84,
      confidenceBand: 'high',
      features: [feat('login', 'login_form', 'OBSERVED'), feat('dash', 'dashboard_account', 'OBSERVED')],
    });
    const refresh = diffClassifications(publicOnly, afterAuth);
    assert.equal(refresh.updated, true);
    assert.ok(refresh.newObservedFeatures.includes('login_form'));
    assert.ok(refresh.newObservedFeatures.includes('dashboard_account'));

    const stale = planQaStrategy({
      classification: publicOnly,
      now: NOW,
      websiteUrlPresent: true,
      discoveryArtifactsPresent: true,
    });
    const fresh = planQaStrategy({
      classification: afterAuth,
      now: NOW,
      websiteUrlPresent: true,
      discoveryArtifactsPresent: true,
      credentialsPresent: true,
    });
    assert.notEqual(stale.classification.primaryType, fresh.classification.primaryType);
    assert.equal(resolveStagePlanSkip('e2e', fresh), null);
    assert.equal(
      fresh.decisions.find((row) => row.id === 'authentication')?.decision,
      'SELECTED'
    );
    assert.notEqual(
      stale.decisions.find((row) => row.id === 'authentication')?.decision,
      fresh.decisions.find((row) => row.id === 'authentication')?.decision
    );
  });
});
