import type { Page } from '@playwright/test';

/** Observed login control locators — discovered from the live DOM, never hard-coded per app. */
export interface ObservedLoginForm {
  usernameLocator: string;
  passwordLocator: string;
  submitLocator: string;
}

const DETECT_LOGIN_FORM = `(() => {
  const password = document.querySelector('input[type="password"]');
  if (!password) return null;

  const locatorFor = function (el) {
    const testId = el.getAttribute('data-test') || el.getAttribute('data-testid');
    if (testId && !(testId.includes('"') && testId.includes("'"))) {
      const attr = el.getAttribute('data-test') ? 'data-test' : 'data-testid';
      const quote = testId.includes('"') ? "'" : '"';
      return '[' + attr + '=' + quote + testId + quote + ']';
    }
    if (el.id && /^[A-Za-z_][A-Za-z0-9_-]*$/.test(el.id)) return '#' + el.id;
    const name = el.getAttribute('name');
    if (name && !(name.includes('"') && name.includes("'"))) {
      const quote = name.includes('"') ? "'" : '"';
      return '[name=' + quote + name + quote + ']';
    }
    return null;
  };

  const isUsernameLike = function (el) {
    if (el.tagName.toLowerCase() !== 'input') return false;
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (['password', 'hidden', 'submit', 'button', 'image', 'reset', 'checkbox', 'radio', 'file'].includes(type)) {
      return false;
    }
    const hay = [
      el.getAttribute('name') || '',
      el.id || '',
      el.getAttribute('autocomplete') || '',
      el.getAttribute('data-test') || '',
      el.getAttribute('data-testid') || '',
      el.getAttribute('placeholder') || '',
      el.getAttribute('aria-label') || '',
    ].join(' ').toLowerCase();
    if (/user|email|login|account/.test(hay)) return true;
    return type === 'text' || type === 'email' || type === 'tel' || !el.getAttribute('type');
  };

  const inputs = Array.from(document.querySelectorAll('input'));
  let username = inputs.find(function (el) { return el !== password && isUsernameLike(el); }) || null;
  if (!username) return null;

  let submit = document.querySelector('input[type="submit"], button[type="submit"]');
  if (!submit) {
    submit = Array.from(document.querySelectorAll('button, input[type="button"], [role="button"]')).find(function (el) {
      const label = ((el.getAttribute('aria-label') || '') + ' ' + (el.textContent || '') + ' ' + (el.value || '')).toLowerCase();
      return /log\\s*in|sign\\s*in|submit/.test(label);
    }) || null;
  }
  if (!submit) return null;

  const usernameLocator = locatorFor(username);
  const passwordLocator = locatorFor(password);
  const submitLocator = locatorFor(submit);
  if (!usernameLocator || !passwordLocator || !submitLocator) return null;

  return { usernameLocator: usernameLocator, passwordLocator: passwordLocator, submitLocator: submitLocator };
})()`;

export async function detectLoginForm(page: Page): Promise<ObservedLoginForm | null> {
  const observed = (await page.evaluate(DETECT_LOGIN_FORM).catch(() => null)) as ObservedLoginForm | null;
  if (!observed?.usernameLocator || !observed.passwordLocator || !observed.submitLocator) return null;
  return observed;
}

/** Requires discovered locators to be visible — avoids clicking hidden duplicate forms. */
const LOGIN_WALL =
  /you can only access|must be logged in|please log in|please sign in|authentication required|sign in to continue/i;

export async function observeLoginWall(page: Page): Promise<{ loginForm: boolean; gatedMessage: string | null }> {
  const form = await detectLoginForm(page);
  if (!form) return { loginForm: false, gatedMessage: null };

  const text = (await page.locator('body').innerText().catch(() => '')).slice(0, 2000);
  const match = text.match(LOGIN_WALL);
  return { loginForm: true, gatedMessage: match ? match[0] : null };
}

export async function resolveVisibleLoginForm(page: Page): Promise<ObservedLoginForm | null> {
  const form = await detectLoginForm(page);
  if (!form) return null;
  for (const locator of [form.usernameLocator, form.passwordLocator, form.submitLocator]) {
    const visible = await page
      .locator(locator)
      .first()
      .isVisible()
      .catch(() => false);
    if (!visible) return null;
  }
  return form;
}
