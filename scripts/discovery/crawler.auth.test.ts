import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startFixtureServer } from '../testing/serve-fixture-site';
import { isPlaywrightBrowserInstalled, MISSING_CHROMIUM_UNIT_REASON } from '../lib/playwright-browsers';
import { crawl } from './crawler';
import { resolveDiscoveryConfig } from '../core/scope';
import { resolveSafetyConfig } from '../core/safety-policy';

test(
  'crawl() with credentials discovers the post-login page; without credentials it does not invent it',
  { timeout: 90000 },
  async () => {
    assert.ok(isPlaywrightBrowserInstalled('chromium'), MISSING_CHROMIUM_UNIT_REASON);
    const server = await startFixtureServer();
    const options = {
      ...resolveDiscoveryConfig({ maxPages: 10, maxDepth: 2, useSitemap: false }),
      safety: resolveSafetyConfig(),
    };

    try {
      const publicOnly = await crawl(`${server.url}/login.html`, options);
      assert.equal(
        publicOnly.pages.some((page) => /authed\.html/.test(page.url)),
        false,
        'must not invent the authenticated inventory page'
      );
      assert.equal(publicOnly.auth?.succeeded, false);
      const loginRow = publicOnly.pages.find((page) => /login\.html/.test(page.url))?.authDiscovery;
      assert.equal(loginRow?.pageType, 'LOGIN_PAGE');
      assert.equal(loginRow?.authentication, 'PUBLIC');

      const authed = await crawl(`${server.url}/login.html`, {
        ...options,
        credentials: { username: 'fixture-user', password: 'fixture-pass' },
      });
      assert.equal(authed.auth?.succeeded, true);
      assert.ok(
        authed.pages.some((page) => /authed\.html/.test(page.url) && page.access === 'authenticated'),
        'post-login inventory must be observed, not invented'
      );
      assert.equal(
        authed.pages.some((page) => /checkout/.test(page.url)),
        false,
        'must not invent checkout'
      );
      const inventoryRow = authed.pages.find((page) => /authed\.html/.test(page.url))?.authDiscovery;
      assert.equal(inventoryRow?.authentication, 'AUTHENTICATED');
      assert.equal(inventoryRow?.pageType, 'PROTECTED');
      assert.ok((authed.authenticationDiscovery?.length ?? 0) >= 1);
    } finally {
      await server.close();
    }
  }
);
