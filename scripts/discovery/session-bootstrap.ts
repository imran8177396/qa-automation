import type { Browser } from '@playwright/test';
import type { DiscoveryCredentials } from './credentials';
import { authWithoutCredentials, observeLoginWall, tryDiscoveryLogin, type AuthAttempt } from './auth-session';

const NAV_TIMEOUT_MS = 30000;

type MemoryStorageState = Awaited<
  ReturnType<Awaited<ReturnType<Browser['newContext']>>['storageState']>
>;

export interface DiscoverySessionBootstrap {
  auth: AuthAttempt;
  storageState?: MemoryStorageState;
  resolvedSeed: string;
}

/**
 * Authentication step for discovery — observed login only (discovery credentials, env-only).
 */
export async function bootstrapDiscoverySession(
  browser: Browser,
  seedUrl: string,
  credentials: DiscoveryCredentials | null | undefined
): Promise<DiscoverySessionBootstrap> {
  const bootstrap = await browser.newContext();
  let resolvedSeed = seedUrl;
  let auth: AuthAttempt = authWithoutCredentials(false);
  let storageState: MemoryStorageState | undefined;

  try {
    const seedPage = await bootstrap.newPage();
    try {
      try {
        await seedPage.goto(seedUrl, { waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT_MS });
        const current = seedPage.url();
        if (current && current !== 'about:blank') resolvedSeed = current;
      } catch {
        /* continue from seed URL */
      }

      await seedPage
        .locator('h1, a[href], input, button')
        .first()
        .waitFor({ state: 'attached', timeout: 5000 })
        .catch(() => undefined);

      const wall = await observeLoginWall(seedPage);
      if (credentials) {
        auth = await tryDiscoveryLogin(seedPage, credentials);
      } else {
        auth = authWithoutCredentials(wall.loginForm);
      }
      if (auth.succeeded) {
        storageState = await bootstrap.storageState();
      }
    } finally {
      await seedPage.close();
    }
  } finally {
    await bootstrap.close();
  }

  return { auth, storageState, resolvedSeed };
}
