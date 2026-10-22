import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classifyPageAuthentication, hasCompleteLoginFormEvidence } from './page-classification';
import type { AuthPageEvidenceSummary } from './discovery-types';
import { isLikelyLoginRoutePath } from './page-evidence';

function emptyEvidence(overrides: Partial<AuthPageEvidenceSummary> = {}): AuthPageEvidenceSummary {
  return {
    passwordInput: false,
    usernameInput: false,
    emailInput: false,
    loginOrSignInButton: false,
    submitButton: false,
    rememberMe: false,
    forgotPasswordLink: false,
    accountOrProfileControl: false,
    logoutOrSignOutControl: false,
    loginFormObserved: false,
    likelyLoginRoute: false,
    gatedMessagePresent: false,
    ...overrides,
  };
}

describe('isLikelyLoginRoutePath()', () => {
  it('matches common login routes without treating arbitrary paths as login', () => {
    assert.equal(isLikelyLoginRoutePath('/login'), true);
    assert.equal(isLikelyLoginRoutePath('/login.html'), true);
    assert.equal(isLikelyLoginRoutePath('/sign-in'), true);
    assert.equal(isLikelyLoginRoutePath('/signin'), true);
    assert.equal(isLikelyLoginRoutePath('/auth/login'), true);
    assert.equal(isLikelyLoginRoutePath('/account/login'), true);
    assert.equal(isLikelyLoginRoutePath('/dashboard'), false);
    assert.equal(isLikelyLoginRoutePath('/catalogue-login-help'), false);
  });
});

describe('classifyPageAuthentication()', () => {
  it('does not mark PROTECTED from /dashboard URL alone', () => {
    const result = classifyPageAuthentication({
      pageUrl: 'https://example.com/dashboard',
      access: 'public',
      authenticatedSession: false,
      evidence: emptyEvidence({ likelyLoginRoute: false }),
    });
    assert.notEqual(result.pageType, 'PROTECTED');
    assert.equal(result.authentication, 'PUBLIC');
    assert.equal(result.pageType, 'PUBLIC_PAGE');
  });

  it('classifies complete login form evidence as LOGIN_PAGE / PUBLIC', () => {
    assert.ok(
      hasCompleteLoginFormEvidence(
        emptyEvidence({
          passwordInput: true,
          usernameInput: true,
          submitButton: true,
        })
      )
    );
    const result = classifyPageAuthentication({
      pageUrl: 'https://example.com/login',
      access: 'public',
      authenticatedSession: false,
      evidence: emptyEvidence({
        passwordInput: true,
        usernameInput: true,
        loginOrSignInButton: true,
        loginFormObserved: true,
        likelyLoginRoute: true,
      }),
    });
    assert.equal(result.pageType, 'LOGIN_PAGE');
    assert.equal(result.authentication, 'PUBLIC');
  });

  it('classifies gated wall as PROTECTED / UNKNOWN authentication', () => {
    const result = classifyPageAuthentication({
      pageUrl: 'https://example.com/inventory.html',
      access: 'gated',
      authenticatedSession: false,
      evidence: emptyEvidence({ gatedMessagePresent: true }),
      gatedMessage: 'You can only access',
    });
    assert.equal(result.pageType, 'PROTECTED');
    assert.equal(result.authentication, 'UNKNOWN');
  });

  it('classifies authenticated session with logout as AUTHENTICATED / PROTECTED', () => {
    const result = classifyPageAuthentication({
      pageUrl: 'https://example.com/authed.html',
      access: 'authenticated',
      authenticatedSession: true,
      evidence: emptyEvidence({ logoutOrSignOutControl: true }),
    });
    assert.equal(result.authentication, 'AUTHENTICATED');
    assert.equal(result.pageType, 'PROTECTED');
  });
});
