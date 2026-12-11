import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  sanitizeAuthAttemptForPersistence,
  sanitizeDiscoveryForPersistence,
  sanitizeOrchestrationForPersistence,
} from './sanitize-persistence';

describe('sanitize persistence', () => {
  it('redacts auth attempt reason and URL userinfo before JSON persistence', () => {
    const out = sanitizeAuthAttemptForPersistence({
      attempted: true,
      succeeded: false,
      reason: 'password=secret-value Bearer sk-test',
      loginPageUrl: 'https://user:pass@example.test/login',
    });
    assert.ok(out);
    assert.doesNotMatch(out.reason, /secret-value/);
    assert.doesNotMatch(out.reason, /sk-test/);
    assert.doesNotMatch(out.loginPageUrl ?? '', /user:pass@/);
  });

  it('sanitizes discovery and orchestration records', () => {
    const discovery = sanitizeDiscoveryForPersistence({
      seedUrl: 'https://example.test/',
      scopeHost: 'example.test',
      crawledAt: new Date().toISOString(),
      pages: [],
      skippedByScope: [],
      pagesDiscoveredRaw: 0,
      pagesDiscoveredUnique: 0,
      truncated: false,
      auth: { attempted: true, succeeded: false, reason: 'token=abc123' },
    });
    assert.doesNotMatch(discovery.auth?.reason ?? '', /abc123/);

    const orch = sanitizeOrchestrationForPersistence({
      generatedAt: new Date().toISOString(),
      seedUrl: 'https://example.test/',
      lifecycle: [],
      caseId: 'LOGIN_FAILED',
      caseLabel: 'Case 5',
      authenticationRequired: true,
      credentialsSource: 'env',
      loginAttempted: true,
      loginSucceeded: false,
      verificationStatus: 'FAILED',
      protectedTesting: { status: 'BLOCKED', reason: 'authorization: Bearer sk-secret-token' },
      publicTestingContinues: true,
      reauthenticateOnExpire: true,
      authReason: 'cookie=session-material',
      manualAuthenticationRequired: false,
      manualGateKind: null,
    });
    assert.doesNotMatch(orch.authReason ?? '', /session-material/);
    assert.match(orch.protectedTesting.reason, /\[REDACTED\]/);
    assert.doesNotMatch(orch.protectedTesting.reason, /Bearer sk-secret-token/);
  });
});
