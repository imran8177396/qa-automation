import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PageMapEntry } from '../discovery/page-map';
import type { UiElementRecord } from '../discovery/ui-scan';
import { classifyPageKind } from './classify';

function page(overrides: Partial<PageMapEntry> = {}): PageMapEntry {
  return {
    url: 'https://example.test/page',
    route: '/page',
    title: 'Page',
    status: 200,
    ok: true,
    depth: 1,
    h1s: ['Page'],
    applicableTestTypes: ['page-sanity'],
    access: 'public',
    ...overrides,
  };
}

function field(overrides: Partial<UiElementRecord> = {}): UiElementRecord {
  return {
    page: 'https://example.test/page',
    elementId: 'el-1',
    elementType: 'input',
    locator: '#email',
    locatorCandidates: ['#email'],
    accessibleName: 'Email',
    visible: true,
    enabled: true,
    required: false,
    interactive: true,
    potentialAction: 'fill / change (no submit)',
    applicableTestTypes: ['form-presence'],
    discoveryStatus: 'DISCOVERED',
    evidence: 'input',
    inputType: 'email',
    ...overrides,
  };
}

describe('classifyPageKind', () => {
  it('classifies LOGIN_PAGE from auth discovery, not from /login route alone', () => {
    const routeOnly = classifyPageKind(page({ route: '/login', url: 'https://example.test/login', title: 'Login' }), {
      seedUrl: 'https://example.test/',
      elements: [],
    });
    assert.notEqual(routeOnly.kind, 'login');

    const withAuth = classifyPageKind(
      page({
        route: '/login',
        url: 'https://example.test/login',
        authDiscovery: {
          url: 'https://example.test/login',
          route: '/login',
          authentication: 'PUBLIC',
          pageType: 'LOGIN_PAGE',
          evidence: {
            passwordInput: true,
            usernameInput: true,
            emailInput: false,
            loginOrSignInButton: true,
            submitButton: true,
            rememberMe: false,
            forgotPasswordLink: false,
            accountOrProfileControl: false,
            logoutOrSignOutControl: false,
            loginFormObserved: true,
            likelyLoginRoute: true,
            gatedMessagePresent: false,
          },
          reason: 'login form observed',
        },
      }),
      { seedUrl: 'https://example.test/', elements: [] }
    );
    assert.equal(withAuth.kind, 'login');
    assert.ok(withAuth.evidence.some((row) => /LOGIN_PAGE/.test(row)));
  });

  it('classifies gated, error, form, home, and unknown from evidence', () => {
    assert.equal(
      classifyPageKind(page({ access: 'gated', gatedReason: 'auth' }), { seedUrl: 'https://example.test/', elements: [] })
        .kind,
      'gated'
    );
    assert.equal(
      classifyPageKind(page({ status: 404, ok: false }), { seedUrl: 'https://example.test/', elements: [] }).kind,
      'error'
    );
    assert.equal(
      classifyPageKind(page(), { seedUrl: 'https://example.test/', elements: [field()] }).kind,
      'form'
    );
    assert.equal(
      classifyPageKind(page({ url: 'https://example.test/', route: '/', title: 'Home' }), {
        seedUrl: 'https://example.test/',
        elements: [],
      }).kind,
      'home'
    );
    assert.equal(
      classifyPageKind(page({ title: '', h1s: [] }), { seedUrl: 'https://example.test/', elements: [] }).kind,
      'unknown'
    );
  });

  it('classifies listing only when list/table/card elements were observed', () => {
    const result = classifyPageKind(page({ title: 'Items' }), {
      seedUrl: 'https://example.test/',
      elements: [field({ elementType: 'list', inputType: null, elementId: 'list-1' })],
    });
    assert.equal(result.kind, 'listing');
  });
});
