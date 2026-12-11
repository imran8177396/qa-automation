import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectEdgeHeaderFindings } from './edge-headers';

const base = { url: 'https://example.com/', isLoopback: false, setCookies: [] as string[] };
const find = (rows: ReturnType<typeof collectEdgeHeaderFindings>, rule: string) => rows.filter((r) => r.rule === rule);

test('a versioned Server or X-Powered-By header is a WARNING and the value is not copied', () => {
  const rows = collectEdgeHeaderFindings({ ...base, headers: { server: 'nginx/1.18.0', 'x-powered-by': 'PHP/7.4.3' } });
  const hit = find(rows, 'version-disclosure')[0];
  assert.equal(hit.status, 'WARNING');
  assert.ok(!JSON.stringify(hit).includes('1.18.0'));
});

test('an unversioned Server header passes', () => {
  assert.equal(find(collectEdgeHeaderFindings({ ...base, headers: { server: 'cloudflare' } }), 'version-disclosure')[0].status, 'PASS');
});

test('CORS: wildcard with credentials is a WARNING, wildcard alone a NOTE, no header no row', () => {
  const cors = (headers: Record<string, string>) => find(collectEdgeHeaderFindings({ ...base, headers }), 'cors-wildcard');
  assert.equal(cors({ 'access-control-allow-origin': '*', 'access-control-allow-credentials': 'true' })[0].status, 'WARNING');
  assert.equal(cors({ 'access-control-allow-origin': '*' })[0].status, 'NOTE');
  assert.equal(cors({ 'access-control-allow-origin': 'https://a.example' })[0].status, 'PASS');
  assert.equal(cors({}).length, 0);
});

test('missing COOP and CORP are NOTE, never FAIL; present ones pass', () => {
  const none = collectEdgeHeaderFindings({ ...base, headers: {} });
  assert.equal(find(none, 'coop')[0].status, 'NOTE');
  assert.equal(find(none, 'corp')[0].status, 'NOTE');
  const set = collectEdgeHeaderFindings({ ...base, headers: { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-site' } });
  assert.equal(find(set, 'coop')[0].status, 'PASS');
  assert.equal(find(set, 'corp')[0].status, 'PASS');
});

test('cookie prefix rules: __Host- and __Secure- violations are WARNING, a valid cookie gives no row', () => {
  const rows = (setCookies: string[]) => find(collectEdgeHeaderFindings({ ...base, headers: {}, setCookies }), 'cookie-prefix');
  assert.equal(rows(['__Host-id=1; Secure; Path=/; HttpOnly']).length, 0);
  assert.equal(rows(['__Host-id=1; Secure; Path=/app; Domain=example.com'])[0].status, 'WARNING');
  assert.equal(rows(['__Secure-id=1; Path=/'])[0].status, 'WARNING');
  assert.equal(rows(['sid=1; Path=/']).length, 0);
});

test('no cookie value is ever copied into a finding', () => {
  const rows = collectEdgeHeaderFindings({ ...base, headers: {}, setCookies: ['__Secure-id=topsecretvalue; Path=/'] });
  assert.ok(!JSON.stringify(rows).includes('topsecretvalue'));
});
