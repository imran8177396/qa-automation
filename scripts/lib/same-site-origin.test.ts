import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PageMap } from '../discovery/page-map';
import { resolveDiscoveredPageTargets } from './discovered-page-targets';
import { sameSiteOrigin } from './suite-origin';
import type { ResolvedUiTarget } from './ui-target';

test('www and the apex host are the same site, in both directions', () => {
  assert.equal(sameSiteOrigin('https://www.example.test', 'https://example.test'), true);
  assert.equal(sameSiteOrigin('https://example.test/', 'https://www.example.test/x'), true);
  assert.equal(sameSiteOrigin('https://Example.test', 'https://example.test'), true);
});

test('a different host, scheme or port is a different site', () => {
  assert.equal(sameSiteOrigin('https://app.example.test', 'https://example.test'), false);
  assert.equal(sameSiteOrigin('http://example.test', 'https://example.test'), false);
  assert.equal(sameSiteOrigin('https://example.test:8443', 'https://example.test'), false);
  assert.equal(sameSiteOrigin('https://notexample.test', 'https://example.test'), false);
  assert.equal(sameSiteOrigin('not a url', 'https://example.test'), false);
});

const pageMap = {
  seedUrl: 'https://www.example.test/',
  pages: [
    { ok: true, url: 'https://www.example.test/', route: '/' },
    { ok: true, url: 'https://www.example.test/about', route: '/about' },
  ],
} as unknown as PageMap;

const target = (origin: string): ResolvedUiTarget =>
  ({ url: origin, origin, isLoopback: false }) as unknown as ResolvedUiTarget;

test('a run targeting the apex host uses the pages discovered on www instead of falling back to the homepage', () => {
  const resolved = resolveDiscoveredPageTargets({ target: target('https://example.test'), fallback: [], pageMap });
  assert.equal(resolved.source, 'discovery');
  assert.deepEqual(resolved.pages.map((page) => page.path), ['/', '/about']);
});

test('a genuinely different origin still falls back to the homepage', () => {
  const resolved = resolveDiscoveredPageTargets({ target: target('https://other.test'), fallback: [], pageMap });
  assert.equal(resolved.source, 'homepage-fallback');
  assert.equal(resolved.pages.length, 1);
});
