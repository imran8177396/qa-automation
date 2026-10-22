import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DiscoveryResult } from '../discovery/types';
import type { PageMap } from '../discovery/page-map';
import { emptyIntelligenceArtifacts, type IntelligenceArtifacts } from './load-artifacts';
import { auditIntelligence } from './audit';

const NOW = '2026-10-09T00:00:00.000Z';

function pageMapFixture(): PageMap {
  return {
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
      {
        url: 'https://example.test/secret',
        route: '/secret',
        title: '',
        status: 200,
        ok: true,
        depth: 1,
        h1s: [],
        applicableTestTypes: ['page-sanity'],
        access: 'gated',
        gatedReason: 'login required',
      },
    ],
    routes: [
      { path: '/', url: 'https://example.test/', title: 'Home', source: 'crawl' },
      { path: '/secret', url: 'https://example.test/secret', title: '', source: 'crawl' },
    ],
    navigation: [],
    skippedByScope: ['https://other.test/'],
    categoryStatus: [],
  };
}

describe('auditIntelligence', () => {
  it('is MISSING when no artifacts exist and does not invent pages', () => {
    const audit = auditIntelligence(emptyIntelligenceArtifacts(), NOW);
    assert.equal(audit.completeness, 'MISSING');
    assert.equal(audit.counts.pages, 0);
    assert.equal(audit.seedUrl, null);
    assert.ok(audit.gaps.some((gap) => gap.status === 'REQUIRES_CONFIGURATION'));
    assert.ok(audit.artifacts.every((row) => row.presence === 'missing'));
  });

  it('records gated pages, empty titles, and counts from the page map', () => {
    const artifacts: IntelligenceArtifacts = {
      ...emptyIntelligenceArtifacts(),
      pageMap: pageMapFixture(),
    };
    const audit = auditIntelligence(artifacts, NOW);
    assert.equal(audit.counts.pages, 2);
    assert.equal(audit.counts.gatedPages, 1);
    assert.equal(audit.counts.skippedByScope, 1);
    assert.ok(audit.gaps.some((gap) => gap.id.includes('missing-title')));
    assert.ok(audit.gaps.some((gap) => gap.id.includes('gated') && gap.status === 'BLOCKED'));
  });

  it('marks a truncated crawl PARTIAL', () => {
    const discovery: DiscoveryResult = {
      seedUrl: 'https://example.test/',
      scopeHost: 'example.test',
      crawledAt: NOW,
      pages: [],
      skippedByScope: [],
      pagesDiscoveredRaw: 40,
      pagesDiscoveredUnique: 20,
      truncated: true,
    };
    const audit = auditIntelligence({ ...emptyIntelligenceArtifacts(), discovery }, NOW);
    assert.equal(audit.completeness, 'PARTIAL');
    assert.equal(audit.counts.truncated, true);
  });
});
