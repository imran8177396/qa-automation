import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emptyIntelligenceArtifacts } from './load-artifacts';
import { runIntelligenceEngine } from './engine';
import { renderIntelligenceMarkdown } from './markdown';
import type { IntelligenceArtifacts } from './load-artifacts';
import type { PageMap } from '../discovery/page-map';

const NOW = '2026-10-09T12:00:00.000Z';

describe('runIntelligenceEngine', () => {
  it('returns REQUIRES_CONFIGURATION when discovery artifacts are missing', () => {
    const result = runIntelligenceEngine({
      enabled: true,
      artifacts: emptyIntelligenceArtifacts(),
      now: NOW,
    });
    assert.equal(result.status, 'REQUIRES_CONFIGURATION');
    assert.equal(result.audit.completeness, 'MISSING');
    assert.equal(result.classification.pages.length, 0);
    assert.equal(result.engine, 'website-intelligence');
    assert.equal(result.executionPlan.schema, 'qa-strategy-plan/v1');
    assert.ok(result.executionPlan.selected.some((row) => row.id === 'preflight'));
    assert.ok(result.executionPlan.selected.some((row) => row.id === 'coverage'));
    assert.ok(result.executionPlan.selected.some((row) => row.id === 'reporting-final'));
    assert.ok(result.executionPlan.decisions.every((row) => row.reason && row.evidenceRefs.length > 0));
  });

  it('returns NOT_TESTED when disabled and does not classify injected pages', () => {
    const pageMap: PageMap = {
      generatedAt: NOW,
      seedUrl: 'https://example.test/',
      scopeHost: 'example.test',
      truncated: false,
      pages: [
        {
          url: 'https://example.test/',
          route: '/',
          title: 'Home',
          status: 200,
          ok: true,
          depth: 0,
          h1s: ['Home'],
          applicableTestTypes: ['page-sanity'],
          access: 'public',
        },
      ],
      routes: [],
      navigation: [],
      skippedByScope: [],
      categoryStatus: [],
    };
    const artifacts: IntelligenceArtifacts = { ...emptyIntelligenceArtifacts(), pageMap };
    const result = runIntelligenceEngine({ enabled: false, artifacts, now: NOW });
    assert.equal(result.status, 'NOT_TESTED');
    assert.equal(result.classification.pages.length, 0);
  });

  it('PASSes an honest audit of a page map and writes readable markdown', () => {
    const pageMap: PageMap = {
      generatedAt: NOW,
      seedUrl: 'https://example.test/',
      scopeHost: 'example.test',
      truncated: false,
      pages: [
        {
          url: 'https://example.test/',
          route: '/',
          title: 'Home',
          status: 200,
          ok: true,
          depth: 0,
          h1s: ['Home'],
          applicableTestTypes: ['page-sanity'],
          access: 'public',
        },
      ],
      routes: [{ path: '/', url: 'https://example.test/', title: 'Home', source: 'crawl' }],
      navigation: [],
      skippedByScope: [],
      categoryStatus: [],
    };
    const result = runIntelligenceEngine({
      enabled: true,
      artifacts: { ...emptyIntelligenceArtifacts(), pageMap },
      now: NOW,
    });
    assert.equal(result.status, 'PASS');
    assert.equal(result.classification.pages[0]?.kind, 'home');
    assert.equal(result.siteClassification.schema, 'website-classification/v1');
    assert.ok(result.siteClassification.primaryType);
    assert.ok(result.strategy.plannedCount > 0);
    assert.equal(result.executionPlan.schema, 'qa-strategy-plan/v1');
    assert.ok(result.executionPlan.selected.some((row) => row.id === 'functional-ui'));
    const md = renderIntelligenceMarkdown(result);
    assert.match(md, /Website Intelligence Report/);
    assert.match(md, /home/);
    assert.match(md, /Site classification/);
    assert.match(md, /QA strategy plan/);
    assert.match(md, /Classification refresh/);
    assert.match(md, /does not crawl/i);
    assert.match(md, /not a test result/i);
    assert.ok(result.planValidation.selectedStageKeys.includes('e2e'));
    assert.ok(result.classificationRefresh);
  });
});
