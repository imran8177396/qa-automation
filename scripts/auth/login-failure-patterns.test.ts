import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compileLoginFailurePatterns, DEFAULT_LOGIN_FAILURE_PATTERNS } from './login-failure-patterns';

describe('compileLoginFailurePatterns()', () => {
  it('includes defaults and compiles custom regex strings', () => {
    const patterns = compileLoginFailurePatterns(['session\\s+expired']);
    assert.ok(patterns.length > DEFAULT_LOGIN_FAILURE_PATTERNS.length);
    assert.ok(patterns.some((row) => row.pattern.test('session expired')));
  });
});

describe('DEFAULT_LOGIN_FAILURE_PATTERNS', () => {
  it('matches common English and non-English failure phrases', () => {
    assert.ok(DEFAULT_LOGIN_FAILURE_PATTERNS.some((row) => row.pattern.test('Invalid username or password')));
    assert.ok(DEFAULT_LOGIN_FAILURE_PATTERNS.some((row) => row.pattern.test('Credenciales inválidas')));
    assert.ok(DEFAULT_LOGIN_FAILURE_PATTERNS.some((row) => row.pattern.test('Account locked')));
  });
});
