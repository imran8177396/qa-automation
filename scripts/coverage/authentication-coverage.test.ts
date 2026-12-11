import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNotApplicableSessionLifecycleReport } from '../auth/session-lifecycle-runner';
import { buildAuthenticationCoverage } from './authentication-coverage';
import { AUTHENTICATION_COVERAGE_CATEGORY_IDS } from './authentication-coverage-types';
import type { CoverageRecord } from './types';

test('buildAuthenticationCoverage() emits all authentication category checkpoints', () => {
  const report = buildAuthenticationCoverage({
    pageMap: null,
    ui: null,
    discovery: null,
    records: [],
    orchestration: null,
    seedUrl: 'http://app.test/',
  });
  assert.equal(report.checkpoints.length, AUTHENTICATION_COVERAGE_CATEGORY_IDS.length);
  assert.equal(report.claimsCompleteAuthenticationCoverage, false);
  assert.equal(report.authenticationRequired, false);
});

test('buildAuthenticationCoverage() never shows a PASS lifecycle headline when authentication is NOT_REQUIRED', () => {
  const lifecycle = buildNotApplicableSessionLifecycleReport({
    baseURL: 'http://app.test/',
    reason: 'Authentication NOT_REQUIRED for this target (case NO_AUTHENTICATION) — session lifecycle is not applicable.',
  });
  const report = buildAuthenticationCoverage({
    pageMap: null,
    ui: null,
    discovery: null,
    records: [],
    orchestration: null,
    seedUrl: 'http://app.test/',
    sessionLifecycle: lifecycle,
  });
  const headline = report.headline.find((row) => row.label === 'Session lifecycle');
  assert.equal(headline?.status, 'NOT_APPLICABLE');
  assert.equal(report.sessionLifecycleSummary?.passCount, 0);
  for (const id of ['LOGIN_SUCCESS', 'LOGOUT', 'SESSION_EXPIRATION'] as const) {
    assert.equal(report.checkpoints.find((row) => row.id === id)?.status, 'NOT_APPLICABLE', id);
  }
});

test('buildAuthenticationCoverage() marks credential gap as BLOCKED — not PASS', () => {
  const report = buildAuthenticationCoverage({
    pageMap: {
      generatedAt: '',
      seedUrl: 'http://app.test/login',
      scopeHost: 'app.test',
      truncated: false,
      pages: [],
      routes: [],
      navigation: [],
      categoryStatus: [],
      skippedByScope: [],
    },
    ui: null,
    discovery: {
      seedUrl: 'http://app.test/login',
      scopeHost: 'app.test',
      crawledAt: new Date().toISOString(),
      pages: [],
      skippedByScope: [],
      pagesDiscoveredRaw: 0,
      pagesDiscoveredUnique: 0,
      truncated: false,
      authenticationDiscovery: [
        {
          url: 'http://app.test/login',
          route: '/login',
          authentication: 'PUBLIC',
          pageType: 'LOGIN_PAGE',
          reason: 'login',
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
        },
      ],
      auth: { attempted: false, succeeded: false, reason: 'no credentials' },
    },
    records: [],
    orchestration: {
      generatedAt: new Date().toISOString(),
      seedUrl: 'http://app.test/login',
      lifecycle: [],
      caseId: 'CREDENTIALS_UNAVAILABLE',
      caseLabel: 'Case 4',
      authenticationRequired: true,
      credentialsSource: 'none',
      loginAttempted: false,
      loginSucceeded: false,
      verificationStatus: null,
      protectedTesting: {
        status: 'BLOCKED',
        reason: 'Authentication credentials were not supplied.',
      },
      publicTestingContinues: true,
      reauthenticateOnExpire: true,
      authReason: null,
      manualAuthenticationRequired: false,
      manualGateKind: null,
    },
    seedUrl: 'http://app.test/login',
  });

  assert.equal(report.hasResidualGaps, true);
  const credsHeadline = report.headline.find((row) => row.label === 'Credentials supplied');
  assert.equal(credsHeadline?.status, 'BLOCKED');
  const loginAction = report.checkpoints.find((row) => row.id === 'LOGIN_ACTION');
  assert.equal(loginAction?.status, 'BLOCKED');
});

test('buildAuthenticationCoverage() counts protected route buckets without treating BLOCKED as PASS', () => {
  const protectedUrl = 'http://app.test/dashboard';
  const records: CoverageRecord[] = [
    {
      id: 'PAGE-0001',
      page: protectedUrl,
      element: protectedUrl,
      type: 'page',
      kind: 'page',
      status: 'TESTED',
      reason: 'ok',
      recommendedTest: '',
    },
    {
      id: 'PAGE-0002',
      page: 'http://app.test/admin',
      element: 'admin',
      type: 'page',
      kind: 'page',
      status: 'BLOCKED',
      reason: 'blocked',
      recommendedTest: '',
    },
  ];
  const report = buildAuthenticationCoverage({
    pageMap: {
      generatedAt: '',
      seedUrl: protectedUrl,
      scopeHost: 'app.test',
      truncated: false,
      pages: [
        {
          url: protectedUrl,
          route: '/dashboard',
          title: 'Dashboard',
          status: 200,
          ok: true,
          depth: 0,
          h1s: [],
          authentication: 'AUTHENTICATED',
          applicableTestTypes: [],
        },
        {
          url: 'http://app.test/admin',
          route: '/admin',
          title: 'Admin',
          status: 200,
          ok: true,
          depth: 0,
          h1s: [],
          authentication: 'AUTHENTICATED',
          applicableTestTypes: [],
        },
      ],
      routes: [],
      navigation: [],
      categoryStatus: [],
      skippedByScope: [],
    },
    ui: null,
    discovery: null,
    records,
    orchestration: {
      generatedAt: new Date().toISOString(),
      seedUrl: protectedUrl,
      lifecycle: [],
      caseId: 'AUTHENTICATED',
      caseLabel: 'Case 2',
      authenticationRequired: true,
      credentialsSource: 'env',
      loginAttempted: true,
      loginSucceeded: true,
      verificationStatus: 'AUTHENTICATED',
      protectedTesting: { status: 'ENABLED', reason: 'ok' },
      publicTestingContinues: true,
      reauthenticateOnExpire: true,
      authReason: null,
      manualAuthenticationRequired: false,
      manualGateKind: null,
    },
    seedUrl: protectedUrl,
  });

  assert.equal(report.protectedRoutes.discovered, 2);
  assert.equal(report.protectedRoutes.passed, 1);
  assert.equal(report.protectedRoutes.blocked, 1);
  assert.equal(report.protectedRoutes.tested, 1);
  assert.equal(report.hasResidualGaps, true);
});
