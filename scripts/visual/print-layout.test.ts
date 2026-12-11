import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, type Browser } from '@playwright/test';
import { isPlaywrightBrowserInstalled, MISSING_CHROMIUM_UNIT_REASON } from '../lib/playwright-browsers';
import { COLLECT_PRINT_SAMPLE, judgePrintLayout, type PrintSample } from './print-layout';

function sample(partial: Partial<PrintSample> = {}): PrintSample {
  return { scrollWidth: 1280, clientWidth: 1280, textLength: 2000, overflowing: [], fixedCoverage: [], ...partial };
}

test('a print layout that fits, keeps its text and has no big fixed overlay passes', () => {
  assert.equal(judgePrintLayout(sample(), sample({ textLength: 1900, fixedCoverage: [{ name: 'header', percent: 8 }] })).status, 'PASS');
});

test('sideways overflow in print fails and names the wide elements', () => {
  const verdict = judgePrintLayout(sample(), sample({ scrollWidth: 1500, overflowing: ['table#prices right=1500'] }));
  assert.equal(verdict.status, 'FAIL');
  assert.match(verdict.detail, /1500px wide in a 1280px viewport/);
  assert.match(verdict.detail, /table#prices/);
});

test('content that disappears in print fails', () => {
  const verdict = judgePrintLayout(sample(), sample({ textLength: 400 }));
  assert.equal(verdict.status, 'FAIL');
  assert.match(verdict.detail, /400 of 2000/);
});

test('a large fixed element fails; a small one does not', () => {
  assert.equal(judgePrintLayout(sample(), sample({ fixedCoverage: [{ name: 'div#cookie', percent: 40 }] })).status, 'FAIL');
  assert.equal(judgePrintLayout(sample(), sample({ fixedCoverage: [{ name: 'header', percent: 25 }] })).status, 'PASS');
});

test('a page with too little screen text is NOT_TESTED, never PASS', () => {
  const verdict = judgePrintLayout(sample({ textLength: 20 }), sample({ textLength: 20 }));
  assert.equal(verdict.status, 'NOT_TESTED');
});

test('the in-page sampler sees print-hidden content, overflow and a fixed banner', { timeout: 90000 }, async () => {
  assert.ok(isPlaywrightBrowserInstalled('chromium'), MISSING_CHROMIUM_UNIT_REASON);
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({ timeout: 30000 });
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    const filler = 'Lorem ipsum dolor sit amet. '.repeat(20);
    await page.setContent(
      '<!doctype html><style>' +
        '.wide{width:100px} .banner{display:none;position:fixed;left:0;top:0;width:100%;height:80%;background:#ccc}' +
        '@media print{.hide{display:none} .wide{width:1200px} .banner{display:block}}' +
        '</style><body>' +
        `<p>${filler}</p><div class="hide">${filler}${filler}</div><div class="wide">wide</div><div class="banner">cookie</div></body>`
    );
    await page.emulateMedia({ media: 'screen' });
    const screen = (await page.evaluate(COLLECT_PRINT_SAMPLE)) as PrintSample;
    await page.emulateMedia({ media: 'print' });
    const print = (await page.evaluate(COLLECT_PRINT_SAMPLE)) as PrintSample;
    assert.ok(print.textLength < screen.textLength);
    assert.ok(print.scrollWidth > print.clientWidth);
    assert.ok(print.fixedCoverage.some((row) => row.percent > 25));
    const verdict = judgePrintLayout(screen, print);
    assert.equal(verdict.status, 'FAIL');
    assert.ok(verdict.problems.length >= 2);
  } finally {
    await browser?.close();
  }
});
