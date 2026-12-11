import { test, expect } from '../../../fixtures/qa-test';
import { PATHS } from '../../../scripts/lib/paths';
import { readJsonIfExists } from '../../../scripts/discovery/write-json';
import type { UiInventory } from '../../../scripts/discovery/ui-scan';
import { discoveryLandingHasLoginForm } from '../../../scripts/lib/discovered-page-targets';
import { isFixtureUiTarget } from '../../../scripts/lib/ui-target';

/**
 * Visual state change: empty vs filled form.
 * Fill only — never submit (safety policy).
 * Fixture contact.html is NOT_APPLICABLE on a live origin.
 * Live origins use a discovered form on the resolved target when present.
 */
test.describe('visual states @visual', () => {
  if (isFixtureUiTarget()) {
    test('contact form empty state', async ({ visualPage }) => {
      await visualPage.open('/contact.html');
      await visualPage.expectElementScreenshot(visualPage.firstForm, 'contact-form-empty.png');
    });

    test('contact form filled state without submit', async ({ visualPage }) => {
      await visualPage.open('/contact.html');
      await visualPage.fillContactPreview();
      await visualPage.expectElementScreenshot(visualPage.firstForm, 'contact-form-filled.png');
    });
    return;
  }

  const ui = readJsonIfExists<UiInventory>(PATHS.uiInventoryFile);
  if (discoveryLandingHasLoginForm(ui)) {
    test('discovered form empty state', async ({ visualPage }) => {
      await visualPage.open('/');
      await visualPage.expectElementScreenshot(visualPage.firstForm, 'live-login-form-empty.png');
    });
  } else {
    test('login-form visual states — no login form observed on this target', () => {
      test.info().annotations.push({
        type: 'NOT_APPLICABLE',
        description: 'NOT_APPLICABLE: no login form was observed on the resolved target. Locators were not invented.',
      });
      expect('NOT_APPLICABLE').toBe('NOT_APPLICABLE');
    });
  }

  test('fixture contact-form states recorded as NOT_APPLICABLE on live origin', () => {
    const reason =
      'NOT_APPLICABLE: /contact.html filled/empty visual states are fixture-only.';
    test.info().annotations.push({ type: 'NOT_APPLICABLE', description: reason });
    expect('NOT_APPLICABLE').toBe('NOT_APPLICABLE');
  });
});
