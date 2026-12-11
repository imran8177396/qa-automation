import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuthenticationOrchestration,
  isAuthenticationRequiredFromDiscovery,
} from './authentication-integration';
import { CREDENTIALS_UNAVAILABLE_REASON } from '../auth/credential-resolver';
import { MANUAL_AUTHENTICATION_REQUIRED_REASON } from '../auth/manual-authentication-gate';
import type { DiscoveryResult } from '../discovery/types';
import type { NormalizedPageAuthentication } from '../auth/discovery-types';

function loginRow(): NormalizedPageAuthentication {
  return {
    url: 'http://app.test/login',
    route: '/login',
    authentication: 'PUBLIC',
    pageType: 'LOGIN_PAGE',
    reason: 'login form observed',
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
  };
}

function discovery(overrides: Partial<DiscoveryResult> = {}): DiscoveryResult {
  return {
    seedUrl: 'http://app.test/',
    scopeHost: 'app.test',
    crawledAt: new Date().toISOString(),
    pages: [],
    skippedByScope: [],
    pagesDiscoveredRaw: 0,
    pagesDiscoveredUnique: 0,
    truncated: false,
    ...overrides,
  };
}

test('isAuthenticationRequiredFromDiscovery() is false without login or gated evidence', () => {
  assert.equal(isAuthenticationRequiredFromDiscovery(discovery()), false);
});

test('Case 4 — credentials unavailable blocks protected testing with standard reason', () => {
  const record = buildAuthenticationOrchestration({
    discovery: discovery({
      authenticationDiscovery: [loginRow()],
      auth: { attempted: false, succeeded: false, reason: 'no credentials' },
    }),
    credentialsSource: 'none',
  });
  assert.equal(record.caseId, 'CREDENTIALS_UNAVAILABLE');
  assert.equal(record.protectedTesting.status, 'BLOCKED');
  assert.equal(record.protectedTesting.reason, CREDENTIALS_UNAVAILABLE_REASON);
  assert.equal(record.publicTestingContinues, true);
});

test('Case 2 — successful login enables protected testing', () => {
  const record = buildAuthenticationOrchestration({
    discovery: discovery({
      authenticationDiscovery: [loginRow()],
      auth: { attempted: true, succeeded: true, reason: 'verified' },
    }),
    credentialsSource: 'env',
  });
  assert.equal(record.caseId, 'AUTHENTICATED');
  assert.equal(record.protectedTesting.status, 'ENABLED');
});

test('Case 5 — login failure blocks protected testing without FAIL semantics in record', () => {
  const record = buildAuthenticationOrchestration({
    discovery: discovery({
      authenticationDiscovery: [loginRow()],
      auth: { attempted: true, succeeded: false, reason: 'Invalid credentials' },
    }),
    credentialsSource: 'env',
  });
  assert.equal(record.caseId, 'LOGIN_FAILED');
  assert.equal(record.protectedTesting.status, 'BLOCKED');
});

test('Case 6 — MFA text yields BLOCKED with manual authentication reason', () => {
  const record = buildAuthenticationOrchestration({
    discovery: discovery({
      authenticationDiscovery: [loginRow()],
      auth: {
        attempted: true,
        succeeded: false,
        reason: 'Enter your two-factor code',
        manualAuthenticationRequired: true,
        manualGateKind: 'MFA',
      },
    }),
    credentialsSource: 'env',
  });
  assert.equal(record.caseId, 'MFA_REQUIRED');
  assert.equal(record.protectedTesting.status, 'BLOCKED');
  assert.equal(record.protectedTesting.reason, MANUAL_AUTHENTICATION_REQUIRED_REASON);
  assert.equal(record.verificationStatus, 'BLOCKED');
  assert.equal(record.manualAuthenticationRequired, true);
});

test('Case 8 — OTP text maps to MANUAL_AUTHENTICATION_REQUIRED', () => {
  const record = buildAuthenticationOrchestration({
    discovery: discovery({
      authenticationDiscovery: [loginRow()],
      auth: {
        attempted: true,
        succeeded: false,
        reason: 'Enter your one-time code',
        manualAuthenticationRequired: true,
        manualGateKind: 'OTP',
      },
    }),
    credentialsSource: 'env',
  });
  assert.equal(record.caseId, 'MANUAL_AUTHENTICATION_REQUIRED');
  assert.equal(record.manualGateKind, 'OTP');
  assert.equal(record.protectedTesting.reason, MANUAL_AUTHENTICATION_REQUIRED_REASON);
});
