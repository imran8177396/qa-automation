import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applySessionLifecycleToCheckpoints } from './authentication-session-lifecycle';
import type { AuthenticationCoverageCheckpoint } from './authentication-coverage-types';

describe('authentication session lifecycle merge', () => {
  it('patches LOGOUT checkpoint from lifecycle artifact', () => {
    const checkpoints: AuthenticationCoverageCheckpoint[] = [
      { id: 'LOGOUT', label: 'Logout', status: 'UNTESTED', reason: 'before' },
      { id: 'LOGIN_SUCCESS', label: 'Login success', status: 'UNTESTED', reason: 'before' },
    ];
    applySessionLifecycleToCheckpoints(checkpoints, {
      generatedAt: new Date().toISOString(),
      seedUrl: 'http://127.0.0.1',
      baseURL: 'http://127.0.0.1',
      executionId: 'test',
      safeLogoutExecuted: true,
      passCount: 1,
      failCount: 0,
      notTestedCount: 0,
      scenarios: [
        {
          id: 'LOGOUT',
          label: 'Logout',
          status: 'PASS',
          reason: 'Logout control was activated on the test session.',
          timestamp: new Date().toISOString(),
        },
        {
          id: 'SUCCESSFUL_LOGIN',
          label: 'Successful login',
          status: 'PASS',
          reason: 'ok',
          timestamp: new Date().toISOString(),
        },
      ],
    });
    assert.equal(checkpoints.find((row) => row.id === 'LOGOUT')?.status, 'PASS');
    assert.equal(checkpoints.find((row) => row.id === 'LOGIN_SUCCESS')?.status, 'PASS');
  });
});
