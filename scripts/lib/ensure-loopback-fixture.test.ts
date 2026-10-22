import assert from 'node:assert/strict';
import { describe, it, after } from 'node:test';
import { startFixtureServer } from '../testing/serve-fixture-site';
import { ensureLoopbackFixtureForUrl } from './ensure-loopback-fixture';
import { probeFixtureSite } from '../testing/serve-fixture-site';

describe('ensureLoopbackFixtureForUrl', () => {
  it('passes through non-loopback URLs', async () => {
    const result = await ensureLoopbackFixtureForUrl('https://example.com/app');
    assert.equal(result.effectiveUrl, 'https://example.com/app/');
    assert.equal(result.started, false);
    assert.equal(result.close, null);
  });

  it('reuses an in-process fixture without starting a child', async () => {
    const server = await startFixtureServer(0);
    try {
      const port = new URL(server.url).port;
      const result = await ensureLoopbackFixtureForUrl(`http://127.0.0.1:${port}/`);
      assert.equal(result.started, false);
      assert.ok(await probeFixtureSite(server.url));
      assert.equal(result.effectiveUrl, `http://127.0.0.1:${port}/`);
    } finally {
      await server.close();
    }
  });
});
