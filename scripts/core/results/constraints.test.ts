import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CanonicalConstraintError, insertAttempt } from './constraints';
import { buildCanonicalAttempt } from './identity';
import { buildCanonicalStore } from './persist';

function attempt(attemptNumber: number, overrides: { attemptId?: string; testCaseId?: string; runId?: string } = {}) {
  const built = buildCanonicalAttempt({
    projectId: 'default',
    environmentId: 'development',
    runId: overrides.runId ?? 'run-1',
    testCaseId: overrides.testCaseId ?? 'TC-dup',
    attemptNumber,
    module: 'ui',
    testCategory: 'e2e',
    targetUrl: 'https://example.test/',
    sourceStatus: 'PASS',
  });
  return overrides.attemptId ? { ...built, attemptId: overrides.attemptId } : built;
}

describe('canonical uniqueness constraints', () => {
  it('rejects a duplicate attemptId', () => {
    const store = new Map();
    const first = attempt(0);
    insertAttempt(store, first);
    assert.throws(() => insertAttempt(store, first), (error: unknown) => {
      assert.ok(error instanceof CanonicalConstraintError);
      assert.equal(error.code, 'duplicate-attempt');
      return true;
    });
  });

  it('rejects a duplicate (runId, testCaseId, attemptNumber) even with a different attemptId', () => {
    const store = new Map();
    insertAttempt(store, attempt(0));
    assert.throws(
      () => insertAttempt(store, attempt(0, { attemptId: 'run-1::TC-dup::a0-extra' })),
      (error: unknown) => {
        assert.ok(error instanceof CanonicalConstraintError);
        assert.equal(error.code, 'duplicate-attempt-number');
        return true;
      }
    );
  });

  it('allows the same test case under a different run or a later attempt number', () => {
    const store = new Map();
    insertAttempt(store, attempt(0));
    insertAttempt(store, attempt(1));
    insertAttempt(store, attempt(0, { runId: 'run-2' }));
    assert.equal(store.size, 3);
  });

  it('does not merge duplicate attempts when building a store', () => {
    const first = attempt(0);
    assert.throws(() => buildCanonicalStore({ attempts: [first, first] }), /Duplicate canonical attemptId/);
  });

  it('rejects missing identity fields', () => {
    const store = new Map();
    const invalid = { ...attempt(0), runId: '   ' };
    assert.throws(() => insertAttempt(store, invalid), /requires runId/);
  });
});
