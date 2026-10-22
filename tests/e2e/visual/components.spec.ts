import { test, expect } from '../../../fixtures/qa-test';
import { PATHS } from '../../../scripts/lib/paths';
import { readJsonIfExists } from '../../../scripts/discovery/write-json';
import type { UiInventory } from '../../../scripts/discovery/ui-scan';
import { discoveryLandingHasLoginForm } from '../../../scripts/lib/discovered-page-targets';
import { isFixtureUiTarget } from '../../../scripts/lib/ui-target';

/**
 * Region screenshots catch alignment, typography, clipping, and missing images.
 * Fixture-only locators (logo, danger zone, contact.html) are recorded as
 * NOT_APPLICABLE on a live origin. Live origins use discovery landing helpers
 * (form + observed heading) against the resolved target — no second website.
 */
test.describe('visual components @visual', () => {
  if (isFixtureUiTarget()) {
    test('home heading typography', async ({ visualPage }) => {
      await visualPage.open('/');
      await visualPage.expectElementScreenshot(visualPage.heading, 'home-heading.png');
    });

    test('home navigation alignment', async ({ visualPage }) => {
      await visualPage.open('/');
      await visualPage.expectElementScreenshot(visualPage.nav, 'home-nav.png');
    });

    test('home logo is present and unclipped', async ({ visualPage }) => {
      await visualPage.open('/');
      await visualPage.expectElementScreenshot(visualPage.logo, 'home-logo.png');
    });

    test('contact form container', async ({ visualPage }) => {
      await visualPage.open('/contact.html');
      await visualPage.expectElementScreenshot(visualPage.firstForm, 'contact-form.png');
    });

    test('danger-zone section does not overlap newsletter', async ({ visualPage }) => {
      await visualPage.open('/danger.html');
      await visualPage.expectElementScreenshot(visualPage.dangerZone, 'danger-zone.png');
    });
    return;
  }

  const ui = readJsonIfExists<UiInventory>(PATHS.uiInventoryFile);
  if (discoveryLandingHasLoginForm(ui)) {
    test('discovered login heading typography', async ({ visualPage }) => {
      await visualPage.open('/');
      await visualPage.expectHeadingHasTypography();
      await visualPage.expectElementScreenshot(visualPage.observedHeading, 'live-login-heading.png');
    });

    test('discovered login form container', async ({ visualPage }) => {
      await visualPage.open('/');
      await visualPage.expectRegionIntact(visualPage.firstForm, 'discovered login form');
      await visualPage.expectElementScreenshot(visualPage.firstForm, 'live-login-form.png');
    });
  } else {
    test('login-form visual components — no login form observed on this target', () => {
      test.info().annotations.push({
        type: 'NOT_APPLICABLE',
        description: 'NOT_APPLICABLE: no login form was observed on the resolved target. Locators were not invented.',
      });
      expect('NOT_APPLICABLE').toBe('NOT_APPLICABLE');
    });
  }

  test('fixture-only visual components recorded as NOT_APPLICABLE on live origin', () => {
    const reason =
      'NOT_APPLICABLE: fixture locators (Fixture logo, /contact.html, /danger.html) do not apply to the live origin.';
    test.info().annotations.push({ type: 'NOT_APPLICABLE', description: reason });
    expect('NOT_APPLICABLE').toBe('NOT_APPLICABLE');
  });
});
