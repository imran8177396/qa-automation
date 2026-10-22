import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PageMap } from '../discovery/page-map';
import type { UiElementRecord } from '../discovery/ui-scan';
import type { QaConfig } from '../types';
import { summarizeExploration } from './coverage-note';
import { generateExplorationCatalog } from './generate';
import { resolveExplorationLimits } from './limits';
import { buildExplorationModel } from './model';
import { mulberry32 } from './rng';
import { shrinkToFailingPrefix, shrinkWhile } from './shrink';
import type { ExplorationAction } from './types';

function config(overrides: QaConfig['exploration'] = {}): QaConfig {
  return {
    project: { name: 'fixture' },
    urls: { website: 'http://127.0.0.1:4173/', api: '' },
    pipeline: { steps: [], failFast: false },
    safety: { enabled: true, dangerKeywords: ['delete', 'pay', 'purchase'] },
    content: { expectedValues: [] },
    exploration: { enabled: true, seed: 7, maxScenarios: 10, maxDepth: 2, maxActions: 4, ...overrides },
  } as unknown as QaConfig;
}

function pageMap(): PageMap {
  return {
    generatedAt: '2026-01-01T00:00:00.000Z',
    seedUrl: 'http://127.0.0.1:4173/',
    scopeHost: '127.0.0.1:4173',
    truncated: false,
    pages: [
      {
        url: 'http://127.0.0.1:4173/',
        route: '/',
        title: 'Home',
        status: 200,
        ok: true,
        depth: 0,
        h1s: ['Home'],
        applicableTestTypes: [],
        access: 'public',
      },
      {
        url: 'http://127.0.0.1:4173/about.html',
        route: '/about.html',
        title: 'About',
        status: 200,
        ok: true,
        depth: 1,
        h1s: ['About'],
        applicableTestTypes: [],
        access: 'public',
      },
      {
        url: 'http://127.0.0.1:4173/authed.html',
        route: '/authed.html',
        title: 'Authed',
        status: 200,
        ok: true,
        depth: 1,
        h1s: [],
        applicableTestTypes: [],
        access: 'gated',
      },
    ],
    routes: [],
    navigation: [
      {
        from: 'http://127.0.0.1:4173/',
        to: 'http://127.0.0.1:4173/about.html',
        linkText: 'About',
        inScope: true,
        applicableTestTypes: [],
        potentialAction: 'navigate',
      },
      {
        from: 'http://127.0.0.1:4173/',
        to: 'http://127.0.0.1:4173/authed.html',
        linkText: 'Account',
        inScope: true,
        applicableTestTypes: [],
        potentialAction: 'navigate',
      },
    ],
    skippedByScope: [],
    categoryStatus: [],
  };
}

function element(partial: Partial<UiElementRecord> & Pick<UiElementRecord, 'elementId' | 'page' | 'locator'>): UiElementRecord {
  return {
    elementType: 'link',
    locatorCandidates: partial.locator ? [partial.locator] : [],
    accessibleName: 'About',
    visible: true,
    enabled: true,
    required: false,
    interactive: true,
    potentialAction: 'navigate',
    applicableTestTypes: [],
    discoveryStatus: 'DISCOVERED',
    evidence: 'observed',
    locatorStable: true,
    ...partial,
  };
}

describe('exploration generation', () => {
  it('resolves limits and rejects non-positive values', () => {
    const limits = resolveExplorationLimits(config({ maxDepth: 0, maxScenarios: 3 }));
    assert.equal(limits.maxDepth, 3);
    assert.equal(limits.maxScenarios, 3);
    assert.equal(limits.seed, 7);
  });

  it('generates a negative path and a safe transition from observed controls', () => {
    const catalog = generateExplorationCatalog({
      pageMap: pageMap(),
      elements: [
        element({
          elementId: 'about-link',
          page: 'http://127.0.0.1:4173/',
          locator: 'a[href="/about.html"]',
          href: 'http://127.0.0.1:4173/about.html',
        }),
        element({
          elementId: 'name-field',
          page: 'http://127.0.0.1:4173/',
          locator: '[data-test="name"]',
          elementType: 'input',
          required: true,
          inputType: 'text',
          accessibleName: 'Name',
          href: null,
        }),
      ],
      config: config(),
      orchestration: null,
      generatedAt: '2026-01-01T00:00:00.000Z',
    });
    const negative = catalog.scenarios.find((row) => row.sourceFeature === 'name-field');
    const hop = catalog.scenarios.find((row) => row.actions.some((step) => step.kind === 'click-link'));
    assert.ok(negative);
    assert.equal(negative?.status, 'generated');
    assert.equal(negative?.actions[0]?.kind, 'fill-no-submit');
    assert.equal(negative?.actions[0]?.fillValue, '');
    assert.equal(negative?.expectedOutcome.kind, 'evidence');
    assert.ok(hop);
    assert.equal(hop?.safetyLevel, 'safe');
    assert.equal(catalog.officialCoverage, false);
    assert.ok(catalog.scenarios.every((row) => row.seed === 7));
    assert.ok(catalog.scenarios.every((row) => row.preconditions.length > 0));
  });

  it('blocks destructive, submit, and protected transitions', () => {
    const model = buildExplorationModel({
      pageMap: pageMap(),
      elements: [
        element({
          elementId: 'pay',
          page: 'http://127.0.0.1:4173/',
          locator: 'a.pay',
          href: 'http://127.0.0.1:4173/about.html',
          accessibleName: 'Pay now',
        }),
        element({
          elementId: 'gated',
          page: 'http://127.0.0.1:4173/',
          locator: 'a.account',
          href: 'http://127.0.0.1:4173/authed.html',
          accessibleName: 'Account',
          authentication: 'AUTHENTICATED',
        }),
      ],
      workflows: {
        generatedAt: '2026-01-01T00:00:00.000Z',
        seedUrl: 'http://127.0.0.1:4173/',
        workflows: [
          {
            id: 'WF-0001',
            kind: 'form-submit',
            title: 'Contact submit',
            status: 'DISCOVERED',
            evidence: 'form',
            potentialAction: 'submit',
            applicableTestTypes: [],
          },
        ],
        categoryStatus: [],
      },
      config: config(),
      orchestration: {
        generatedAt: '2026-01-01T00:00:00.000Z',
        seedUrl: 'http://127.0.0.1:4173/',
        lifecycle: [],
        caseId: 'CREDENTIALS_UNAVAILABLE',
        caseLabel: 'Case 4',
        authenticationRequired: true,
        credentialsSource: 'none',
        loginAttempted: false,
        loginSucceeded: false,
        verificationStatus: null,
        protectedTesting: { status: 'BLOCKED', reason: 'Authentication credentials were not supplied.' },
        publicTestingContinues: true,
        reauthenticateOnExpire: false,
        authReason: null,
        manualAuthenticationRequired: false,
        manualGateKind: null,
      },
    });
    assert.equal(model.edges.find((edge) => edge.sourceFeature === 'pay')?.executable, false);
    assert.equal(model.edges.find((edge) => edge.sourceFeature === 'gated')?.executable, false);
    assert.equal(model.blockedWorkflows.length, 1);

    const catalog = generateExplorationCatalog({
      pageMap: pageMap(),
      elements: [
        element({
          elementId: 'pay',
          page: 'http://127.0.0.1:4173/',
          locator: 'a.pay',
          href: 'http://127.0.0.1:4173/about.html',
          accessibleName: 'Pay now',
        }),
      ],
      workflows: {
        generatedAt: '2026-01-01T00:00:00.000Z',
        seedUrl: 'http://127.0.0.1:4173/',
        workflows: [
          {
            id: 'WF-0001',
            kind: 'form-submit',
            title: 'Contact submit',
            status: 'DISCOVERED',
            evidence: 'form',
            potentialAction: 'submit',
            applicableTestTypes: [],
          },
        ],
        categoryStatus: [],
      },
      config: config(),
      generatedAt: '2026-01-01T00:00:00.000Z',
    });
    assert.ok(catalog.scenarios.some((row) => row.status === 'blocked'));
    assert.ok(catalog.promotionProposals.every((row) => row.targetSuite === 'review-only'));
    assert.equal(catalog.scenarios.some((row) => row.actions.some((step) => step.kind === 'click-link' && step.sourceFeature === 'pay')), false);
  });

  it('is reproducible for the same seed and inventory', () => {
    const input = {
      pageMap: pageMap(),
      elements: [
        element({
          elementId: 'about-link',
          page: 'http://127.0.0.1:4173/',
          locator: 'a[href="/about.html"]',
          href: 'http://127.0.0.1:4173/about.html',
        }),
      ],
      config: config({ seed: 42 }),
      generatedAt: '2026-01-01T00:00:00.000Z',
    };
    const a = generateExplorationCatalog(input);
    const b = generateExplorationCatalog(input);
    assert.deepEqual(
      a.scenarios.map((row) => row.id),
      b.scenarios.map((row) => row.id)
    );
    assert.deepEqual(a.scenarios.map((row) => row.actions), b.scenarios.map((row) => row.actions));
    const rngA = [mulberry32(42)(), mulberry32(42)()];
    const rngB = [mulberry32(42)(), mulberry32(42)()];
    assert.deepEqual(rngA, rngB);
  });

  it('shrinks a failing sequence and drops earlier observe steps', () => {
    const actions: ExplorationAction[] = [
      { index: 0, kind: 'observe', url: 'http://127.0.0.1:4173/', locator: 'h1', sourceFeature: 'h1' },
      { index: 1, kind: 'click-link', url: 'http://127.0.0.1:4173/', locator: 'a', href: 'http://127.0.0.1:4173/about.html', sourceFeature: 'a' },
      { index: 2, kind: 'click-link', url: 'http://127.0.0.1:4173/about.html', locator: 'a.more', href: 'http://127.0.0.1:4173/', sourceFeature: 'more' },
    ];
    const prefix = shrinkToFailingPrefix(actions, 1);
    assert.equal(prefix.length, 1);
    assert.equal(prefix[0]?.sourceFeature, 'a');
    const shrunk = shrinkWhile(actions, (seq) => seq.some((step) => step.sourceFeature === 'more'));
    assert.equal(shrunk[shrunk.length - 1]?.sourceFeature, 'more');
    assert.ok(shrunk.length < actions.length);
  });

  it('caps scenario volume and keeps approved at zero', () => {
    const catalog = generateExplorationCatalog({
      pageMap: pageMap(),
      elements: [
        element({
          elementId: 'about-link',
          page: 'http://127.0.0.1:4173/',
          locator: 'a[href="/about.html"]',
          href: 'http://127.0.0.1:4173/about.html',
        }),
        element({
          elementId: 'name-field',
          page: 'http://127.0.0.1:4173/',
          locator: '[data-test="name"]',
          elementType: 'input',
          required: true,
          inputType: 'text',
          accessibleName: 'Name',
          href: null,
        }),
      ],
      config: config({ maxScenarios: 1 }),
      generatedAt: '2026-01-01T00:00:00.000Z',
    });
    assert.equal(catalog.scenarios.length, 1);
    assert.equal(catalog.scenarios.filter((row) => row.status === 'approved').length, 0);
    const buckets = summarizeExploration(catalog, {
      generatedAt: '2026-01-01T00:00:00.000Z',
      seed: catalog.seed,
      officialCoverageExcluded: true,
      counts: {
        generated: 0,
        approved: 0,
        executed: 0,
        passed: 1,
        failed: 0,
        blocked: 0,
        'requires-review': 0,
      },
      rows: [
        {
          id: catalog.scenarios[0].id,
          seed: catalog.seed,
          status: 'passed',
          reason: 'observed',
          actions: catalog.scenarios[0].actions,
        },
      ],
    });
    assert.equal(buckets.executed, 1);
    assert.equal(buckets.generated, 0);
    assert.equal(buckets.approved, 0);
  });

  it('does not count disabled generation as scenarios', () => {
    const catalog = generateExplorationCatalog({
      pageMap: pageMap(),
      elements: [],
      config: config({ enabled: false }),
      generatedAt: '2026-01-01T00:00:00.000Z',
    });
    assert.equal(catalog.enabled, false);
    assert.equal(catalog.scenarios.length, 0);
    assert.equal(catalog.officialCoverage, false);
  });
});
