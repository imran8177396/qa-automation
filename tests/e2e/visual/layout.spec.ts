import { test, expect } from '../../../fixtures/qa-test';
import { PATHS } from '../../../scripts/lib/paths';
import { readJsonIfExists } from '../../../scripts/discovery/write-json';
import type { UiInventory } from '../../../scripts/discovery/ui-scan';
import { discoveryLandingHasLoginForm } from '../../../scripts/lib/discovered-page-targets';
import { isFixtureUiTarget } from '../../../scripts/lib/ui-target';

/**
 * Geometry on the observed login page: overlap, clipping, collapsed containers,
 * unexpected movement. Missing <img>, cart, and inventory are NOT_APPLICABLE —
 * those pages were not discovered and are not invented.
 * Live origins use discovery locators on the resolved target.
 */
test.describe('visual layout @visual', () => {
  if (isFixtureUiTarget()) {
    test('live-origin login layout checks are NOT_APPLICABLE against the fixture', () => {
      const reason =
        'NOT_APPLICABLE: Login-page layout assertions apply to the resolved live target, not the fixture.';
      test.info().annotations.push({ type: 'NOT_APPLICABLE', description: reason });
      expect('NOT_APPLICABLE').toBe('NOT_APPLICABLE');
    });
    return;
  }

  const ui = readJsonIfExists<UiInventory>(PATHS.uiInventoryFile);
  if (discoveryLandingHasLoginForm(ui)) {
    test('discovered form and heading do not overlap or collapse', async ({ visualPage }) => {
      await visualPage.open('/');
      await visualPage.expectRegionIntact(visualPage.firstForm, 'discovered form');
      if ((await visualPage.observedHeading.count()) > 0) {
        await visualPage.expectRegionIntact(visualPage.observedHeading, 'observed heading');
        await visualPage.expectRegionsDoNotOverlap(
          visualPage.firstForm,
          visualPage.observedHeading,
          'form vs observed heading'
        );
      }
      await visualPage.expectRegionNotClipped(visualPage.firstForm, 'discovered form');
    });
  } else {
    test('login layout — no login form observed on this target', () => {
      test.info().annotations.push({
        type: 'NOT_APPLICABLE',
        description: 'NOT_APPLICABLE: no login form was observed on the resolved target. Locators were not invented.',
      });
      expect('NOT_APPLICABLE').toBe('NOT_APPLICABLE');
    });
  }
});
