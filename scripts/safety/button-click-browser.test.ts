import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, type Browser, type Page } from '@playwright/test';
import { isPlaywrightBrowserInstalled, MISSING_CHROMIUM_UNIT_REASON } from '../lib/playwright-browsers';
import { DiscoveredPage } from '../../pages/DiscoveredPage';

const HTML = `<!doctype html><html><body>
<button id="accordion" aria-expanded="false" onclick="this.setAttribute('aria-expanded', this.getAttribute('aria-expanded')==='true'?'false':'true')">Services</button>
<button id="dead-accordion" aria-expanded="false">Industries</button>
<button id="writer" onclick="fetch('/api/x',{method:'POST',body:'{}'})">Next slide</button>
<button id="noisy" onclick="console.error('boom')">Info</button>
<button id="plain" onclick="document.title='clicked'">Open panel</button>
<button id="submit" type="submit">Go</button>
<button id="buy">Buy now</button>
<form><button id="in-form">Menu</button></form>
<button id="dlg" onclick="document.getElementById('d').style.display='block'">Details</button>
<div id="d" role="dialog" style="display:none" tabindex="-1"><button id="x">x</button></div>
<button id="dlg-stuck" onclick="document.getElementById('s').style.display='block'">More</button>
<div id="s" role="dialog" style="display:none">stuck</div>
<script>document.addEventListener('keydown',function(e){if(e.key==='Escape')document.getElementById('d').style.display='none'})</script>
</body></html>`;

async function withPage(run: (discovered: DiscoveredPage, page: Page) => Promise<void>): Promise<void> {
  assert.ok(isPlaywrightBrowserInstalled('chromium'), MISSING_CHROMIUM_UNIT_REASON);
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({ timeout: 30000 });
    const page = await browser.newPage();
    await page.route('http://app.test/**', (route) =>
      route.request().url().endsWith('/api/x')
        ? route.fulfill({ status: 204 })
        : route.fulfill({ status: 200, contentType: 'text/html', body: HTML })
    );
    await page.goto('http://app.test/');
    await run(new DiscoveredPage(page), page);
  } finally {
    await browser?.close();
  }
}

test('clickButtonSafely() passes for a working accordion, a plain button and a dialog Escape closes', { timeout: 90000 }, async () => {
  await withPage(async (d) => {
    await d.clickButtonSafely('#accordion');
    await d.clickButtonSafely('#plain');
    await d.clickButtonSafely('#dlg');
  });
});

test('clickButtonSafely() fails when a press sends a write request, logs a console error, or aria-expanded does not change', { timeout: 90000 }, async () => {
  await withPage(async (d) => {
    await assert.rejects(d.clickButtonSafely('#writer'), /can write/);
    await assert.rejects(d.clickButtonSafely('#noisy'), /console error/);
    await assert.rejects(d.clickButtonSafely('#dead-accordion'), /aria-expanded/);
    await assert.rejects(d.clickButtonSafely('#dlg-stuck'), /did not close on Escape/);
  });
});

test('clickButtonSafely() refuses submit, in-form and commit-label buttons without pressing them', { timeout: 90000 }, async () => {
  await withPage(async (d, page) => {
    for (const id of ['#submit', '#buy', '#in-form']) {
      await assert.rejects(d.clickButtonSafely(id), /refusing to press/);
    }
    assert.equal(await page.title(), '', 'no refused button was pressed');
  });
});
