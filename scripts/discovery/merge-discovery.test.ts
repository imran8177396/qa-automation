import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeDiscoveredPages } from './merge-discovery';
import type { DiscoveredPage } from './types';

function page(url: string, overrides: Partial<DiscoveredPage> = {}): DiscoveredPage {
  return {
    url,
    status: 200,
    ok: true,
    title: url,
    h1s: [],
    formCount: 0,
    linkCount: 0,
    consoleErrors: [],
    failedRequests: [],
    depth: 0,
    metaDescription: null,
    canonicalUrl: null,
    robotsMeta: null,
    ogTitle: null,
    ogDescription: null,
    ogImage: null,
    totalImages: 0,
    imagesWithoutAlt: 0,
    access: 'public',
    ...overrides,
  };
}

test('mergeDiscoveredPages() keeps public pages and adds authenticated-only URLs', () => {
  const publicPages = [page('http://app.test/about'), page('http://app.test/login.html')];
  const authedPages = [page('http://app.test/dashboard', { access: 'authenticated' })];
  const { pages, meta } = mergeDiscoveredPages(publicPages, authedPages);
  assert.equal(meta.mergedUniqueCount, 3);
  assert.equal(meta.authenticatedPageCount, 1);
  const dashboard = pages.find((row) => /dashboard/.test(row.url));
  assert.equal(dashboard?.inventoryAuthentication, 'AUTHENTICATED');
  const about = pages.find((row) => /about/.test(row.url));
  assert.equal(about?.inventoryAuthentication, 'PUBLIC');
});

test('mergeDiscoveredPages() upgrades gated public stubs with authenticated evidence', () => {
  const publicPages = [page('http://app.test/orders', { access: 'gated', ok: false })];
  const authedPages = [
    page('http://app.test/orders', { access: 'authenticated', ok: true, title: 'Orders' }),
  ];
  const { pages } = mergeDiscoveredPages(publicPages, authedPages);
  assert.equal(pages.length, 1);
  assert.equal(pages[0]?.access, 'authenticated');
  assert.equal(pages[0]?.inventoryAuthentication, 'AUTHENTICATED');
});

test('mergeDiscoveredPages() does not replace fully crawled public pages', () => {
  const publicPages = [page('http://app.test/about', { title: 'About us' })];
  const authedPages = [page('http://app.test/about', { title: 'About (session)' })];
  const { pages } = mergeDiscoveredPages(publicPages, authedPages);
  assert.equal(pages.length, 1);
  assert.equal(pages[0]?.title, 'About us');
  assert.equal(pages[0]?.inventoryAuthentication, 'PUBLIC');
});
