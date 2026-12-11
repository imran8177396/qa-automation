import { test } from '@playwright/test';
import { expectPageLoads } from './helpers/page-load';

/**
 * Homepage smoke against Playwright baseURL (the resolved target).
 * No second origin and no invented page title.
 */
test('resolved target home path should load @cross-browser', async ({ page }) => {
  await expectPageLoads(page, '/');
});
