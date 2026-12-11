import fs from 'node:fs';
import path from 'node:path';
import { test as base, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { HomePage } from '../pages/HomePage';
import { LoginPage } from '../pages/LoginPage';
import { InventoryPage } from '../pages/InventoryPage';
import { DiscoveredPage } from '../pages/DiscoveredPage';
import { VisualPage } from '../pages/VisualPage';
import { ResponsivePage } from '../pages/ResponsivePage';
import { AccessibilityPage } from '../pages/AccessibilityPage';
import { ContactForm } from '../components/ContactForm';
import { LoginForm } from '../components/LoginForm';
import { viewportFromProjectName, type ViewportProfile } from '../scripts/responsive/viewports';
import type { ResponsivePageDef } from '../scripts/responsive/pages';
import type { AccessibilityPageDef } from '../scripts/accessibility/types';
import { createAuthEngine, type AuthEngine } from '../scripts/auth';
import { createAuthContextLifecycle, type AuthContextLifecycleOptions } from '../scripts/auth/context-lifecycle';
import { PATHS } from '../scripts/lib/paths';
import {
  closeOwned,
  createWorkerHealth,
  isAlreadyClosedError,
  markBrowserDisconnected,
  markClosedContextNewPage,
  openOwnedPage,
  type WorkerHealthRecord,
} from '../scripts/playwright/lifecycle';

type QaWorkerFixtures = {
  workerHealth: WorkerHealthRecord;
};

type QaFixtures = {
  homePage: HomePage;
  loginPage: LoginPage;
  inventoryPage: InventoryPage;
  discoveredPage: DiscoveredPage;
  visualPage: VisualPage;
  contactForm: ContactForm;
  loginForm: LoginForm;
  viewportProfile: ViewportProfile;
  openResponsive: (def: ResponsivePageDef) => Promise<ResponsivePage>;
  openAccessibility: (def: AccessibilityPageDef) => Promise<AccessibilityPage>;
  authEngine: AuthEngine;
  /** Opt-in test-scoped context. Not worker-scoped: one context per test, closed before the next test. */
  authenticatedContext: BrowserContext;
  /** Opt-in: Page from authenticatedContext (Chromium/Firefox/WebKit desktop engines only). */
  authenticatedPage: Page;
};

function lifecycleOptions(baseURL: string | undefined): AuthContextLifecycleOptions {
  return { baseURL: baseURL ?? '', loginPath: '/login.html' };
}

function writeWorkerHealth(record: WorkerHealthRecord): void {
  const dir = path.join(PATHS.reports.playwright, 'worker-health');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `worker-${record.workerIndex}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
}

export const test = base.extend<QaFixtures, QaWorkerFixtures>({
  workerHealth: [
    async ({ browser }, use, workerInfo) => {
      const record = createWorkerHealth({
        workerIndex: workerInfo.workerIndex,
        parallelIndex: workerInfo.parallelIndex,
        browserName: workerInfo.project.name,
        connected: browser.isConnected(),
      });
      const onDisconnect = () => markBrowserDisconnected(record);
      browser.on('disconnected', onDisconnect);
      try {
        await use(record);
      } finally {
        browser.off('disconnected', onDisconnect);
        writeWorkerHealth(record);
      }
    },
    { scope: 'worker' },
  ],
  homePage: async ({ page }, use) => {
    await use(new HomePage(page));
  },
  loginPage: async ({ page }, use) => {
    await use(new LoginPage(page));
  },
  inventoryPage: async ({ page }, use) => {
    await use(new InventoryPage(page));
  },
  discoveredPage: async ({ page }, use) => {
    await use(new DiscoveredPage(page));
  },
  visualPage: async ({ page }, use) => {
    await use(new VisualPage(page));
  },
  contactForm: async ({ page }, use) => {
    await use(new ContactForm(page));
  },
  loginForm: async ({ page }, use) => {
    await use(new LoginForm(page));
  },
  viewportProfile: async ({}, use, testInfo) => {
    await use(viewportFromProjectName(testInfo.project.name));
  },
  openResponsive: async ({ page }, use, testInfo) => {
    const profile = viewportFromProjectName(testInfo.project.name);
    await use(async (def) => {
      const responsivePage = new ResponsivePage(page, profile, testInfo, def.name);
      await responsivePage.open(def.path);
      return responsivePage;
    });
  },
  openAccessibility: async ({ page }, use, testInfo) => {
    await use(async (def) => {
      const accessibilityPage = new AccessibilityPage(page, testInfo, def.name);
      await accessibilityPage.open(def.path);
      return accessibilityPage;
    });
  },
  authEngine: async ({}, use) => {
    await use(createAuthEngine());
  },
  authenticatedContext: async ({ browser, baseURL }, use) => {
    const lifecycle = createAuthContextLifecycle(lifecycleOptions(baseURL));
    const opened = await lifecycle.openAuthenticatedContext(browser);
    if (!opened.context) {
      throw new Error(opened.reason);
    }
    try {
      await use(opened.context);
    } finally {
      await closeOwned([opened.context]);
    }
  },
  authenticatedPage: async ({ authenticatedContext, workerHealth }, use, testInfo: TestInfo) => {
    let page: Page | null = null;
    try {
      page = await openOwnedPage(authenticatedContext);
    } catch (error) {
      if (isAlreadyClosedError(error)) markClosedContextNewPage(workerHealth);
      testInfo.annotations.push({
        type: 'browser-lifecycle',
        description: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
    try {
      await use(page);
    } finally {
      await closeOwned([page]);
    }
  },
});

export { expect } from '@playwright/test';
