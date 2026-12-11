import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MANUAL_AUTHENTICATION_REQUIRED_REASON,
  detectManualAuthenticationGateFromText,
  manualAuthenticationCompletionEnabled,
} from './manual-authentication-gate';

describe('manual authentication gate', () => {
  it('detects CAPTCHA, MFA, OTP, and manual verification from text', () => {
    assert.equal(detectManualAuthenticationGateFromText('Please complete the reCAPTCHA')?.kind, 'CAPTCHA');
    assert.equal(detectManualAuthenticationGateFromText('Enter your two-factor code')?.kind, 'MFA');
    assert.equal(detectManualAuthenticationGateFromText('Enter your one-time password')?.kind, 'OTP');
    assert.equal(detectManualAuthenticationGateFromText('Approve sign-in in your authenticator app')?.kind, 'MFA');
    assert.equal(detectManualAuthenticationGateFromText('Manual verification required')?.kind, 'MANUAL_VERIFICATION');
  });

  it('uses the standard blocked reason constant', () => {
    assert.equal(MANUAL_AUTHENTICATION_REQUIRED_REASON, 'Manual authentication step required.');
  });

  it('disables manual completion in CI', () => {
    assert.equal(manualAuthenticationCompletionEnabled({ CI: 'true', QA_AUTH_MANUAL_AUTHENTICATION: '1' }), false);
  });
});
