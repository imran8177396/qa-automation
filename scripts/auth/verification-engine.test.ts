import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  decideAuthenticationVerification,
  protectedFeatureOutcome,
  verificationStatusFromStoredSession,
} from './verification-engine';
import { FAILURE_INDICATOR_IDS, SUCCESS_INDICATOR_IDS } from './verification-signals';
import { PROTECTED_FEATURE_BLOCKED_REASON } from './verification-types';

describe('decideAuthenticationVerification()', () => {
  it('requires at least one success indicator and no failures for AUTHENTICATED', () => {
    const ok = decideAuthenticationVerification({
      success: [SUCCESS_INDICATOR_IDS.logoutControl],
      failure: [],
    });
    assert.equal(ok.status, 'AUTHENTICATED');

    const noSignals = decideAuthenticationVerification({ success: [], failure: [] });
    assert.equal(noSignals.status, 'UNKNOWN');

    const failed = decideAuthenticationVerification({
      success: [SUCCESS_INDICATOR_IDS.urlChanged],
      failure: [FAILURE_INDICATOR_IDS.invalidCredentials],
    });
    assert.equal(failed.status, 'FAILED');
  });
});

describe('protectedFeatureOutcome()', () => {
  it('blocks protected functionality when auth is not established', () => {
    const blocked = protectedFeatureOutcome('FAILED');
    assert.equal(blocked.blocked, true);
    assert.equal(blocked.reason, PROTECTED_FEATURE_BLOCKED_REASON);

    const allowed = protectedFeatureOutcome('AUTHENTICATED');
    assert.equal(allowed.blocked, false);
  });
});

describe('verificationStatusFromStoredSession()', () => {
  it('maps stored session validity to verification statuses', () => {
    assert.equal(verificationStatusFromStoredSession('valid'), 'AUTHENTICATED');
    assert.equal(verificationStatusFromStoredSession('expired'), 'EXPIRED');
    assert.equal(verificationStatusFromStoredSession('invalid'), 'INVALID_SESSION');
  });
});
