import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyOwner } from './owner';
import type { FailureEvidence } from './types';

const evidence = (message: string): FailureEvidence =>
  ({ id: 'x', source: 'e2e', title: 't', testId: 't', errorMessage: message, stackTrace: 'n/a', durationMs: 1, retryCount: 0, attemptStatuses: ['failed'] }) as unknown as FailureEvidence;

test('a target-policy host refusal is CONFIGURATION, not a timeout or a product failure', () => {
  const owner = classifyOwner(
    evidence('TargetPolicyError: Host www.cyberify.co is outside project default allowed hosts.'),
    'NAVIGATION_TIMEOUT'
  );
  assert.equal(owner.ownerClassification, 'CONFIGURATION');
  assert.equal(owner.ownerRuleFired, 'ERROR_TEXT_TARGET_POLICY');
  const base = classifyOwner(
    evidence('Base host a.test is not in the target policy allowed hosts (b.test).'),
    'UNKNOWN'
  );
  assert.equal(base.ownerRuleFired, 'ERROR_TEXT_TARGET_POLICY');
});

test('an ordinary navigation timeout is not treated as a policy refusal', () => {
  const owner = classifyOwner(evidence('page.goto: Timeout 30000ms exceeded.'), 'NAVIGATION_TIMEOUT');
  assert.notEqual(owner.ownerRuleFired, 'ERROR_TEXT_TARGET_POLICY');
});
