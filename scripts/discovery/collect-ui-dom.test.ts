import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, type Browser } from '@playwright/test';
import { isPlaywrightBrowserInstalled, MISSING_CHROMIUM_UNIT_REASON } from '../lib/playwright-browsers';
import { COLLECT_UI_DOM } from './collect-ui-dom';

const HTML = `<!doctype html><html><body>
  <button id="loose">Services</button>
  <button id="typed-button" type="button">Toggle</button>
  <form method="post">
    <button id="in-form">Connect Now</button>
    <button id="in-form-typed" type="button">Cancel</button>
    <input id="input-submit" type="submit" value="Send" />
  </form>
  <button id="explicit-submit" type="submit">Explicit</button>
</body></html>`;

test(
  'a <button> with no type is a submit only inside a form; explicit type=submit and input submit always are',
  { timeout: 60000 },
  async () => {
    assert.ok(isPlaywrightBrowserInstalled('chromium'), MISSING_CHROMIUM_UNIT_REASON);
    let browser: Browser | undefined;
    try {
      browser = await chromium.launch({ timeout: 30000 });
      const page = await browser.newPage();
      await page.setContent(HTML);
      const rows = (await page.evaluate(COLLECT_UI_DOM)) as Array<{ id: string | null; isSubmit: boolean }>;
      const submit = (id: string) => rows.find((row) => row.id === id)?.isSubmit;
      assert.equal(submit('loose'), false, 'a type-less button outside a form is not a submit');
      assert.equal(submit('typed-button'), false);
      assert.equal(submit('in-form'), true, 'a type-less button inside a form submits it');
      assert.equal(submit('in-form-typed'), false);
      assert.equal(submit('input-submit'), true);
      assert.equal(submit('explicit-submit'), true, 'explicit type=submit stays blocked even outside a form');
    } finally {
      await browser?.close();
    }
  }
);
