import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  collectClickjackingFinding,
  collectRateLimitFinding,
  collectSecurityHeaderFindings,
} from './headers';

test('collectSecurityHeaderFindings() FAILs missing headers on a live HTTPS origin', () => {
  const rows = collectSecurityHeaderFindings({
    url: 'https://www.saucedemo.com/',
    headers: {},
    isLoopback: false,
    isHttps: true,
  });
  assert.ok(rows.some((row) => row.rule === 'content-security-policy' && row.status === 'FAIL'));
  assert.ok(rows.some((row) => row.rule === 'strict-transport-security' && row.status === 'FAIL'));
  assert.ok(rows.some((row) => row.rule === 'x-content-type-options' && row.status === 'FAIL'));
  assert.ok(rows.some((row) => row.rule === 'referrer-policy' && row.status === 'FAIL'));
  assert.ok(rows.some((row) => row.rule === 'permissions-policy' && row.status === 'FAIL'));
  assert.ok(rows.some((row) => row.rule === 'clickjacking' && row.status === 'FAIL'));
});

test('collectSecurityHeaderFindings() records NOTE on loopback instead of FAIL', () => {
  const rows = collectSecurityHeaderFindings({
    url: 'http://127.0.0.1:4173/',
    headers: {},
    isLoopback: true,
    isHttps: false,
  });
  assert.ok(rows.some((row) => row.rule === 'x-content-type-options' && row.status === 'NOTE'));
  assert.equal(rows.find((row) => row.rule === 'strict-transport-security')?.status, 'NOT_APPLICABLE');
});

test('collectSecurityHeaderFindings() PASSes when headers are present', () => {
  const rows = collectSecurityHeaderFindings({
    url: 'https://example.com/',
    headers: {
      'content-security-policy': "default-src 'self'",
      'strict-transport-security': 'max-age=31536000',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'permissions-policy': 'geolocation=()',
      'x-frame-options': 'DENY',
    },
    isLoopback: false,
    isHttps: true,
  });
  assert.ok(rows.every((row) => row.status === 'PASS'));
});

function weakRow(headers: Record<string, string>, rule: string) {
  const rows = collectSecurityHeaderFindings({
    url: 'https://example.com/',
    headers: { 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', ...headers },
    isLoopback: false,
    isHttps: true,
  });
  return rows.find((row) => row.rule === rule);
}

test('a present but weak CSP is a WARNING, not a PASS or FAIL', () => {
  assert.equal(weakRow({ 'content-security-policy': "script-src 'self' 'unsafe-inline'" }, 'content-security-policy')?.status, 'WARNING');
  assert.equal(weakRow({ 'content-security-policy': "default-src 'unsafe-eval'" }, 'content-security-policy')?.status, 'WARNING');
  assert.equal(weakRow({ 'content-security-policy': 'script-src *' }, 'content-security-policy')?.status, 'WARNING');
});

test('a CSP with a nonce, or without unsafe script sources, is not judged weak', () => {
  assert.equal(weakRow({ 'content-security-policy': "script-src 'nonce-abc' 'unsafe-inline'" }, 'content-security-policy')?.status, 'PASS');
  assert.equal(weakRow({ 'content-security-policy': "script-src 'self'; style-src 'unsafe-inline'" }, 'content-security-policy')?.status, 'PASS');
});

test('a short or missing HSTS max-age is a WARNING and a long one passes', () => {
  assert.equal(weakRow({ 'strict-transport-security': 'max-age=0' }, 'strict-transport-security')?.status, 'WARNING');
  assert.equal(weakRow({ 'strict-transport-security': 'includeSubDomains' }, 'strict-transport-security')?.status, 'WARNING');
  assert.equal(weakRow({ 'strict-transport-security': 'max-age=15768000' }, 'strict-transport-security')?.status, 'PASS');
});

test('Referrer-Policy unsafe-url is a WARNING; the last listed policy decides', () => {
  assert.equal(weakRow({ 'referrer-policy': 'unsafe-url' }, 'referrer-policy')?.status, 'WARNING');
  assert.equal(weakRow({ 'referrer-policy': 'unsafe-url, strict-origin-when-cross-origin' }, 'referrer-policy')?.status, 'PASS');
});

test('a weak-header finding never copies the header value', () => {
  const row = weakRow({ 'content-security-policy': "script-src 'unsafe-inline' https://secret.example" }, 'content-security-policy');
  assert.ok(!JSON.stringify(row).includes('secret.example'));
});

test('collectSecurityHeaderFindings() treats third-party missing headers as WARNING', () => {
  const rows = collectSecurityHeaderFindings({
    url: 'https://jsonplaceholder.typicode.com/posts',
    headers: {},
    isLoopback: false,
    isHttps: true,
    thirdParty: true,
  });
  assert.ok(rows.some((row) => row.rule === 'content-security-policy' && row.status === 'WARNING'));
});

test('collectClickjackingFinding() accepts CSP frame-ancestors', () => {
  const row = collectClickjackingFinding({
    url: 'https://example.com/',
    headers: { 'content-security-policy': "frame-ancestors 'none'" },
    isLoopback: false,
  });
  assert.equal(row.status, 'PASS');
});

test('collectRateLimitFinding() is NOTE when headers are absent — never a flood', () => {
  const row = collectRateLimitFinding({ url: 'https://example.com/', headers: {} });
  assert.equal(row.status, 'NOTE');
  assert.match(row.detail, /not a flood/i);
});

test('collectRateLimitFinding() PASSes when a RateLimit header is present', () => {
  const row = collectRateLimitFinding({
    url: 'https://example.com/',
    headers: { 'x-ratelimit-limit': '60' },
  });
  assert.equal(row.status, 'PASS');
});
