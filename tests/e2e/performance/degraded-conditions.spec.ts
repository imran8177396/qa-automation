import { test, expect } from '../../../fixtures/qa-test';
import { resolveVisualPages } from '../../../scripts/visual/pages';
import {
  BLOCKED_PAGE_LIMIT,
  SLOW_LOAD_BUDGET_MS,
  SLOW_NETWORK,
  SLOW_PAGE_LIMIT,
  isBlockableThirdParty,
  judgeBlockedThirdParty,
  judgeSlowLoad,
} from '../../../scripts/performance/degraded-conditions';

const allPages = resolveVisualPages().pages;
const pages = allPages.slice(0, SLOW_PAGE_LIMIT);
const blockedPages = allPages.slice(0, BLOCKED_PAGE_LIMIT);

/**
 * Pages under degraded conditions. Each page is only loaded: nothing is clicked or submitted.
 * Slow network: the first pages are loaded on a 3G-like connection (Chromium only, because the throttle uses the
 * Chrome DevTools protocol). The check fails when no heading appears within the budget or the page throws an
 * uncaught error; a long load alone is a NOTE, never a failure.
 */
test.describe('performance degraded conditions @performance', () => {
  for (const pageDef of pages) {
    test(`${pageDef.name} still shows a heading on a slow network`, async ({ page, browserName }) => {
      test.setTimeout(SLOW_LOAD_BUDGET_MS + 60_000);
      if (browserName !== 'chromium') {
        test.info().annotations.push({
          type: 'NOT_APPLICABLE',
          description: 'NOT_APPLICABLE: network throttling uses the Chrome DevTools protocol, which only Chromium offers.',
        });
        expect(browserName).not.toBe('chromium');
        return;
      }
      const client = await page.context().newCDPSession(page);
      await client.send('Network.enable');
      await client.send('Network.emulateNetworkConditions', {
        offline: false,
        downloadThroughput: SLOW_NETWORK.downloadThroughput,
        uploadThroughput: SLOW_NETWORK.uploadThroughput,
        latency: SLOW_NETWORK.latency,
      });

      const pageErrors: string[] = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      const started = Date.now();
      await page.goto(pageDef.path, { waitUntil: 'commit', timeout: SLOW_LOAD_BUDGET_MS });
      const headingVisible = await page
        .getByRole('heading')
        .first()
        .waitFor({ state: 'visible', timeout: Math.max(1_000, SLOW_LOAD_BUDGET_MS - (Date.now() - started)) })
        .then(
          () => true,
          () => false
        );
      const verdict = judgeSlowLoad({ headingVisible, pageErrors, elapsedMs: Date.now() - started });

      for (const note of verdict.notes) test.info().annotations.push({ type: 'NOTE', description: note });
      expect(verdict.status, verdict.detail).toBe('PASS');
    });
  }
});

/**
 * Third-party scripts blocked, as a content blocker would: the first pages are loaded normally (baseline), then again
 * with every script and background data request to another site aborted. The check fails when no heading renders or
 * when blocking causes an uncaught error the normal load did not have. A page that makes no third-party requests is
 * NOT_APPLICABLE. Images, fonts and stylesheets are left alone.
 */
test.describe('performance blocked third parties @performance', () => {
  for (const pageDef of blockedPages) {
    test(`${pageDef.name} still renders with third-party scripts blocked`, async ({ page }) => {
      test.setTimeout(120_000);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));

      await page.goto(pageDef.path, { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading').first().waitFor({ state: 'visible', timeout: 30_000 }).catch(() => undefined);
      await page.waitForTimeout(1_000);
      const baselineErrors = [...errors];
      errors.length = 0;

      let blockedRequests = 0;
      await page.route('**/*', (route) => {
        const request = route.request();
        if (isBlockableThirdParty(request.resourceType(), request.url(), page.url())) {
          blockedRequests += 1;
          return route.abort('blockedbyclient');
        }
        return route.continue();
      });
      await page.goto(pageDef.path, { waitUntil: 'domcontentloaded' });
      const headingVisible = await page
        .getByRole('heading')
        .first()
        .waitFor({ state: 'visible', timeout: 30_000 })
        .then(
          () => true,
          () => false
        );
      await page.waitForTimeout(1_000);

      const verdict = judgeBlockedThirdParty({ headingVisible, baselineErrors, blockedErrors: [...errors], blockedRequests });
      if (verdict.status === 'NOT_APPLICABLE') {
        test.info().annotations.push({ type: 'NOT_APPLICABLE', description: `NOT_APPLICABLE: ${verdict.detail}` });
        expect(verdict.status).toBe('NOT_APPLICABLE');
        return;
      }
      expect(verdict.status, verdict.detail).toBe('PASS');
    });
  }
});
