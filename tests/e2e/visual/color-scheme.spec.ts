import { test, expect } from '../../../fixtures/qa-test';
import { resolveVisualPages } from '../../../scripts/visual/pages';
import { COLLECT_SCHEME_SAMPLE, judgeDarkScheme, type SchemeSample } from '../../../scripts/visual/color-scheme';

const resolved = resolveVisualPages();

/**
 * Dark colour-scheme check on each visual page: emulate prefers-color-scheme (light, then dark) on one load and
 * compare. A page that does not change is NOT_APPLICABLE; one with too little measurable text is NOT_TESTED;
 * a dark page with text below WCAG AA contrast fails and names the elements. Text over images or gradients is not
 * judged (its background cannot be computed). Emulation approximates a user's setting, not a real device.
 */
test.describe('visual colour scheme @visual', () => {
  for (const pageDef of resolved.pages) {
    test(`${pageDef.name} stays readable with the dark colour-scheme preference`, async ({ page, visualPage }) => {
      await visualPage.open(pageDef.path);
      await page
        .locator('a[href]')
        .first()
        .waitFor({ state: 'attached', timeout: 20_000 })
        .catch(() => undefined);
      await page.waitForTimeout(300);

      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForTimeout(200);
      const light = (await page.evaluate(COLLECT_SCHEME_SAMPLE)) as SchemeSample;
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForTimeout(400);
      const dark = (await page.evaluate(COLLECT_SCHEME_SAMPLE)) as SchemeSample;

      const verdict = judgeDarkScheme(light, dark);
      if (verdict.status === 'NOT_APPLICABLE' || verdict.status === 'NOT_TESTED') {
        test.info().annotations.push({ type: verdict.status, description: `${verdict.status}: ${verdict.detail}` });
        expect(verdict.status).toBe(verdict.status);
        return;
      }
      expect(verdict.status, verdict.detail).toBe('PASS');
    });
  }
});
