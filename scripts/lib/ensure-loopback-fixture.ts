import { logSuccess, logWarn } from './logger';
import { isLoopbackUrl } from '../orchestrator/resolve-url';
import {
  DEFAULT_FIXTURE_PORT,
  ensureFixtureChildProcess,
  probeFixtureSite,
} from '../testing/serve-fixture-site';

export interface EnsureLoopbackFixtureOptions {
  /** When true, fixture keeps running after this CLI exits (default for quick commands). */
  persist?: boolean;
}

export interface LoopbackFixtureHandle {
  effectiveUrl: string;
  close: (() => Promise<void>) | null;
  started: boolean;
}

function loopbackOrigin(url: string, port: number): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname === 'localhost' ? '127.0.0.1' : parsed.hostname;
    return `http://${host}:${port}`;
  } catch {
    return `http://127.0.0.1:${port}`;
  }
}

/**
 * When the target is loopback (fixture site), probe the port and start the fixture child if it is down.
 * Reuses an already-running fixture without spawning a second process.
 */
export async function ensureLoopbackFixtureForUrl(
  url: string,
  options: EnsureLoopbackFixtureOptions = {}
): Promise<LoopbackFixtureHandle> {
  const normalized = url.endsWith('/') ? url : `${url}/`;
  if (!isLoopbackUrl(url)) {
    return { effectiveUrl: normalized, close: null, started: false };
  }

  const port = Number(new URL(url).port || DEFAULT_FIXTURE_PORT);
  const origin = loopbackOrigin(url, port);
  const effectiveUrl = `${origin}/`;
  const persist = options.persist !== false;

  if (await probeFixtureSite(origin)) {
    return { effectiveUrl, close: null, started: false };
  }

  const fixture = await ensureFixtureChildProcess(port, { persist });
  if (fixture) {
    logSuccess(`Fixture site running at ${fixture.url}`);
    return {
      effectiveUrl: `${fixture.url}/`,
      close: persist ? null : fixture.close,
      started: true,
    };
  }

  if (await probeFixtureSite(origin)) {
    logWarn(`Fixture port ${port} already in use — reusing responding site`);
    return { effectiveUrl, close: null, started: false };
  }

  throw new Error(
    `Port ${port} is in use but the fixture site at ${origin} did not respond. ` +
      'Stop the conflicting process or set QA_WEBSITE_URL to a reachable loopback target.'
  );
}
