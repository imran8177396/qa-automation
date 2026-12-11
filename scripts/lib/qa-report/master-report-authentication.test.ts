import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildAuthenticationSectionBody, sanitizeReportText } from './master-report-authentication';

describe('master report authentication section', () => {
  it('redacts secret assignments and URL userinfo in sanitized text', () => {
    const out = sanitizeReportText('password=hunter2 Bearer sk-live-abc https://user:pass@host/login');
    assert.doesNotMatch(out, /hunter2/);
    assert.doesNotMatch(out, /sk-live-abc/);
    assert.doesNotMatch(out, /user:pass@/);
  });

  it('builds eighteen subsections when orchestration and coverage exist', () => {
    const body = buildAuthenticationSectionBody({
      executionId: 'QA-TEST-001',
      orchestration: {
        generatedAt: '2026-10-09T00:00:00.000Z',
        seedUrl: 'https://example.test/',
        lifecycle: [],
        caseId: 'NO_AUTHENTICATION',
        caseLabel: 'Case 1 — No authentication',
        authenticationRequired: false,
        credentialsSource: 'none',
        loginAttempted: false,
        loginSucceeded: false,
        verificationStatus: 'NOT_REQUIRED',
        protectedTesting: { status: 'NOT_REQUIRED', reason: 'No auth.' },
        publicTestingContinues: true,
        reauthenticateOnExpire: true,
        authReason: null,
        manualAuthenticationRequired: false,
        manualGateKind: null,
      },
      authCoverage: null,
      discovery: null,
    });
    assert.ok(body);
    assert.equal(body?.subsections.length, 18);
    assert.equal(body?.fields.find((row) => row.label === 'Authentication Required')?.value, 'NO');
  });
});
