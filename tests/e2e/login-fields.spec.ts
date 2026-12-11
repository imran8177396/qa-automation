import { test, expect } from '../../fixtures/qa-test';
import { demoPomSpecsEnabled } from '../../scripts/core/target-policy/catalog';
import { activeTargetPolicy } from '../../scripts/core/target-policy/runtime';

/**
 * Sauce Demo field-level POM example. Same demo host and profile gate as home.spec.ts.
 * It is not selected for a product project such as SchiwoPakistan.
 */
test.beforeEach(() => {
  const policy = activeTargetPolicy();
  test.skip(
    !policy || !demoPomSpecsEnabled(policy),
    'Sauce Demo POM specs run only when targetPolicy.profile is demo and www.saucedemo.com is an allowed host.'
  );
});

test(
  'login username [data-test="username"] is visible, enabled, editable, and optional @cross-browser',
  async ({ loginPage, loginForm }) => {
    await loginPage.open();
    await expect(loginForm.username).toBeVisible();
    await expect(loginForm.username).toBeEnabled();
    await expect(loginForm.username).toBeEditable();
    await expect(loginForm.username).not.toHaveAttribute('required', /.*/);
  }
);

test(
  'login password [data-test="password"] accepts fill without submit @cross-browser',
  async ({ loginPage, loginForm, page }) => {
    await loginPage.open();
    await loginForm.fillWithoutSubmit({ username: 'Sample text', password: 'SamplePass_qa' });
    await expect(loginForm.username).toHaveValue('Sample text');
    await expect(loginForm.password).toHaveValue('SamplePass_qa');
    const baseURL = test.info().project.use.baseURL;
    if (!baseURL) {
      throw new Error('Playwright project use.baseURL is required — refusing to assert against an unknown origin');
    }
    const expectedOrigin = new URL(baseURL).origin;
    await expect(page).toHaveURL((url) => url.origin === expectedOrigin && (url.pathname === '/' || url.pathname === ''));
  }
);

test(
  'login button [data-test="login-button"] is visible and enabled — click not authorized here @cross-browser',
  async ({ loginPage, loginForm }) => {
    await loginPage.open();
    await expect(loginForm.submitButton).toBeVisible();
    await expect(loginForm.submitButton).toBeEnabled();
    await expect(loginForm.submitButton).toHaveAccessibleName(/login/i);
  }
);

test(
  'login form [aria-label="Login"] is present — submission is blocked @cross-browser',
  async ({ loginPage, loginForm, page }) => {
    await loginPage.open();
    await loginForm.expectFieldsPresent();
    await expect(page.getByTestId('inventory-item')).toHaveCount(0);
  }
);
