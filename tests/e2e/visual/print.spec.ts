import { test, expect } from '../../../fixtures/qa-test';
import { resolveVisualPages } from '../../../scripts/visual/pages';
import { COLLECT_PRINT_SAMPLE, judgePrintLayout, type PrintSample } from '../../../scripts/visual/print-layout';

const resolved = resolveVisualPages();

/**
 * Print layout on each visual page, measured with print media emulated (not a paginated print preview):
 * no sideways overflow, the text stays visible, and no large fixed or sticky element covers the sheet.
 * A page with too little text on screen is NOT_TESTED. The page is only loaded; nothing is clicked or submitted.
 */
test.describe('visual print layout @visual', () => {
  for (const pageDef of resolved.pages) {
    test(`${pageDef.name} keeps a usable layout in print media`, async ({ page, visualPage }) => {
      await visualPage.open(pageDef.path);
      await page
        .locator('a[href]')
        .first()
        .waitFor({ state: 'attached', timeout: 20_000 })
        .catch(() => undefined);
      await page.waitForTimeout(300);

      await page.emulateMedia({ media: 'screen' });
      const screen = (await page.evaluate(COLLECT_PRINT_SAMPLE)) as PrintSample;
      await page.emulateMedia({ media: 'print' });
      await page.waitForTimeout(400);
      const print = (await page.evaluate(COLLECT_PRINT_SAMPLE)) as PrintSample;

      const verdict = judgePrintLayout(screen, print);
      if (verdict.status === 'NOT_TESTED') {
        test.info().annotations.push({ type: 'NOT_TESTED', description: `NOT_TESTED: ${verdict.detail}` });
        expect(verdict.status).toBe('NOT_TESTED');
        return;
      }
      expect(verdict.status, verdict.detail).toBe('PASS');
    });
  }
});
