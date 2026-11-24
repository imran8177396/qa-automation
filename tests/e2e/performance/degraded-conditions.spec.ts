import { test, expect } from '../../../fixtures/qa-test';
import { resolveVisualPages } from '../../../scripts/visual/pages';
import { SLOW_LOAD_BUDGET_MS, SLOW_NETWORK, SLOW_PAGE_LIMIT, judgeSlowLoad } from '../../../scripts/performance/degraded-conditions';

const pages = resolveVisualPages().pages.slice(0, SLOW_PAGE_LIMIT);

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
