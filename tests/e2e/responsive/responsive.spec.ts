import { test, expect } from '../../../fixtures/qa-test';
import { RESPONSIVE_CHECK_PREFIX } from '../../../scripts/failures/root-cause';
import { resolveResponsivePages } from '../../../scripts/responsive/pages';

const RESPONSIVE_PAGES = resolveResponsivePages();

/**
 * Runs one check as a step and records a failure softly, so later checks still run.
 * Each finished check adds a `responsive-check` annotation; a check missing from the
 * annotations of a timed-out test never ran (NOT_RUN).
 */
async function check(name: string, body: () => Promise<void>): Promise<boolean> {
  let passed = true;
  await test.step(name, async () => {
    try {
      await body();
    } catch (error) {
      passed = false;
      const detail = (error instanceof Error ? error.message : String(error))
        .replace(/\u001b\[[0-9;]*m/g, '')
        .replace(/^Error:\s*/, '');
      expect.soft(false, `${RESPONSIVE_CHECK_PREFIX}${name}\n${detail}`).toBeTruthy();
    }
  });
  test.info().annotations.push({ type: 'responsive-check', description: `${name}: ${passed ? 'PASSED' : 'FAILED'}` });
  return passed;
}

/**
 * Layout, regions, and functional behavior at each emulated viewport, one page load per
 * page per project. This is viewport emulation — not a real device. Failures include page,
 * viewport, element, expected vs actual, and a screenshot. Missing header/hero/footer pairs
 * and missing chrome are NOT_APPLICABLE — they are not invented. Forms are filled, never
 * submitted. Read-only checks run first; navigation runs last because it leaves the page.
 */
test.describe('responsive page checks @responsive', () => {
  for (const pageDef of RESPONSIVE_PAGES) {
    test(`${pageDef.name} responsive checks`, async ({ openResponsive }) => {
      const page = await openResponsive(pageDef);

      await check('has no horizontal overflow', async () => {
        await page.expectNoHorizontalOverflow();
      });

      await check('landmarks stay in viewport', async () => {
        await page.expectLandmarksInViewport();
      });

      await check('has no collapsed containers', async () => {
        await page.expectNoBrokenContainers();
      });

      await check('does not clip landmark content', async () => {
        await page.expectNoClippedLandmarks();
      });

      await check('cards/grids do not overlap', async () => {
        await page.expectSiblingGroupsDoNotOverlap();
        await page.expectRegionPairDoesNotOverlap('header', 'hero');
        await page.expectRegionPairDoesNotOverlap('hero', 'footer');
        await page.expectRegionPairDoesNotOverlap('header', 'footer');
      });

      const regionsPassed = await check('header / nav / footer / hero / media', async () => {
        await page.expectApplicableRegionVisible('header', page.header);
        await page.expectNavigationChrome();
        await page.expectApplicableRegionVisible('hero', page.hero);
        await page.expectApplicableRegionVisible('cards', page.cards);
        await page.expectApplicableRegionVisible('grid', page.grid);
        await page.expectApplicableRegionVisible('form', page.form);
        await page.expectApplicableRegionVisible('table', page.table);
        await page.expectApplicableRegionVisible('footer', page.footer);
        await page.expectImagesLoadedAndContained();
        await page.expectButtonsUsable();
        await page.expectReadableTypography();
        await page.expectMobileMenuBehavior();
        await page.expectModalOpenClose();
        await page.expectDropdownChange();
      });

      if (!regionsPassed) {
        // A failed menu/modal/dropdown check can leave chrome open; the form and navigation checks need a clean page.
        await test.step('reload page after failed regions check', async () => {
          await page.open(pageDef.path);
        });
      }

      await check('form is fillable without submit', async () => {
        await page.expectFormFillableWithoutSubmit();
      });

      await check('in-scope navigation works', async () => {
        await page.expectInScopeNavigation();
      });
    });
  }
});
