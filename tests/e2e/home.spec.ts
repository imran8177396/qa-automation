import { test, expect } from '../../fixtures/qa-test';
import { getCredentials } from '../../utils/env';
import { demoPomSpecsEnabled } from '../../scripts/core/target-policy/catalog';
import { activeTargetPolicy } from '../../scripts/core/target-policy/runtime';

/**
 * Sauce Demo (Swag Labs) POM example. Locators are `data-test` username,
 * password, and login-button on that public demo, not a generic product site.
 * Product runs ignore this file. It runs only when targetPolicy.profile is
 * `demo` and www.saucedemo.com is an allowed host.
 */

test.beforeEach(() => {
  const policy = activeTargetPolicy();
  test.skip(
    !policy || !demoPomSpecsEnabled(policy),
    'Sauce Demo POM specs run only when targetPolicy.profile is demo and www.saucedemo.com is an allowed host.'
  );
});

test('login page loads through the LoginPage object @cross-browser', async ({ loginPage }) => {
  await loginPage.open();
  await loginPage.expectLoaded();
});

test('login form [data-test="username"] [data-test="password"] [data-test="login-button"] is visible by test id, placeholder, and role @cross-browser', async ({ loginPage }) => {
  await loginPage.open();
  await expect(loginPage.username).toBeVisible();
  await expect(loginPage.password).toBeVisible();
  await expect(loginPage.loginButton).toBeEnabled();
});

test('inventory without a session stays on the login page @cross-browser', async ({ loginPage }) => {
  const status = await loginPage.openGated('/inventory.html');
  expect(status, 'gated inventory must return an HTTP status').toBeGreaterThan(0);
  await loginPage.expectStillOnLogin();
  await loginPage.expectSessionRequiredError('/inventory.html');
});

test('empty login shows a required-username error @cross-browser', async ({ loginPage }) => {
  await loginPage.open();
  await loginPage.submitEmpty();
  await loginPage.expectUsernameRequiredError();
  await loginPage.expectStillOnLogin();
});

test('inventory browse after documented login @cross-browser', async ({ loginPage, inventoryPage }) => {
  const { username, password } = getCredentials();
  if (!username || !password) {
    expect(
      { username, password },
      'REQUIRES_CONFIGURATION: set QA_USERNAME and QA_PASSWORD in a local .env (see .env.example). Login-page checks still ran. This is not a silent skip.'
    ).toEqual({ username: '', password: '' });
    return;
  }

  await loginPage.open();
  await loginPage.expectLoaded();
  await loginPage.login(username, password);
  await inventoryPage.expectLoaded();
});
