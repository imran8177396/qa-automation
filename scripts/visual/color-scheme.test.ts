import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, type Browser } from '@playwright/test';
import { isPlaywrightBrowserInstalled, MISSING_CHROMIUM_UNIT_REASON } from '../lib/playwright-browsers';
import {
  COLLECT_SCHEME_SAMPLE,
  contrastRatio,
  isLargeText,
  judgeDarkScheme,
  parseCssColor,
  type SchemeSample,
  type TextSample,
} from './color-scheme';

function sample(color: string, background: string, extra: Partial<TextSample> = {}): TextSample {
  return {
    tag: 'p',
    text: 'Hello',
    color,
    backgrounds: [background, 'rgba(0, 0, 0, 0)'],
    imageBehind: false,
    fontSizePx: 16,
    fontWeight: 400,
    ...extra,
  };
}

function scheme(samples: TextSample[], signature: string): SchemeSample {
  return { samples, signature };
}

const manyOk = (fg: string, bg: string) => Array.from({ length: 6 }, () => sample(fg, bg));

test('parseCssColor() reads rgb, rgba and space-separated forms', () => {
  assert.deepEqual(parseCssColor('rgb(10, 20, 30)'), { r: 10, g: 20, b: 30, a: 1 });
  assert.equal(parseCssColor('rgba(0, 0, 0, 0.5)')?.a, 0.5);
  assert.equal(parseCssColor('rgb(0 0 0 / 50%)')?.a, 0.5);
  assert.equal(parseCssColor('transparent'), null);
});

test('contrastRatio() matches the WCAG extremes', () => {
  const black = { r: 0, g: 0, b: 0, a: 1 };
  const white = { r: 255, g: 255, b: 255, a: 1 };
  assert.equal(Math.round(contrastRatio(black, white)), 21);
  assert.equal(contrastRatio(white, white), 1);
});

test('isLargeText() follows the WCAG size and bold thresholds', () => {
  assert.equal(isLargeText(24, 400), true);
  assert.equal(isLargeText(19, 700), true);
  assert.equal(isLargeText(19, 400), false);
  assert.equal(isLargeText(16, 700), false);
});

test('a page that looks identical in dark mode is NOT_APPLICABLE, never PASS', () => {
  const same = scheme(manyOk('rgb(0, 0, 0)', 'rgb(255, 255, 255)'), 'a');
  assert.equal(judgeDarkScheme(same, same).status, 'NOT_APPLICABLE');
});

test('readable dark mode passes; low-contrast dark text fails and names the element', () => {
  const light = scheme(manyOk('rgb(0, 0, 0)', 'rgb(255, 255, 255)'), 'light');
  assert.equal(judgeDarkScheme(light, scheme(manyOk('rgb(240, 240, 240)', 'rgb(10, 10, 10)'), 'dark')).status, 'PASS');
  const dim = sample('rgb(60, 60, 60)', 'rgb(10, 10, 10)', { tag: 'h2', text: 'Dim' });
  const bad = judgeDarkScheme(light, scheme([...manyOk('rgb(240, 240, 240)', 'rgb(10, 10, 10)'), dim], 'dark'));
  assert.equal(bad.status, 'FAIL');
  assert.equal(bad.offenders.length, 1);
  assert.match(bad.detail, /h2 "Dim"/);
});

test('too little measurable text, or text over an image, is NOT_TESTED rather than PASS', () => {
  const light = scheme(manyOk('rgb(0, 0, 0)', 'rgb(255, 255, 255)'), 'light');
  const few = manyOk('rgb(240, 240, 240)', 'rgb(10, 10, 10)').slice(0, 2);
  assert.equal(judgeDarkScheme(light, scheme(few, 'dark')).status, 'NOT_TESTED');
  const overImage = Array.from({ length: 8 }, () => sample('rgb(255, 255, 255)', 'rgb(255, 255, 255)', { imageBehind: true }));
  assert.equal(judgeDarkScheme(light, scheme(overImage, 'dark')).status, 'NOT_TESTED');
});

test('a translucent background is composited over the ancestor behind it', () => {
  const light = scheme(manyOk('rgb(0, 0, 0)', 'rgb(255, 255, 255)'), 'light');
  const layered = Array.from({ length: 6 }, () => ({
    ...sample('rgb(230, 230, 230)', 'rgba(0, 0, 0, 0.5)'),
    backgrounds: ['rgba(0, 0, 0, 0.5)', 'rgb(0, 0, 0)'],
  }));
  assert.equal(judgeDarkScheme(light, scheme(layered, 'dark')).status, 'PASS');
});

test('the in-page sampler reports a page that changes under prefers-color-scheme: dark', { timeout: 90000 }, async () => {
  assert.ok(isPlaywrightBrowserInstalled('chromium'), MISSING_CHROMIUM_UNIT_REASON);
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({ timeout: 30000 });
    const page = await browser.newPage();
    await page.setContent(
      '<!doctype html><style>body{background:#fff;color:#000} @media (prefers-color-scheme: dark){body{background:#111;color:#eee}}</style>' +
        '<body><p>One</p><p>Two</p><p>Three</p><h1>Four</h1><p>Five</p><p>Six</p></body>'
    );
    await page.emulateMedia({ colorScheme: 'light' });
    const light = (await page.evaluate(COLLECT_SCHEME_SAMPLE)) as SchemeSample;
    await page.emulateMedia({ colorScheme: 'dark' });
    const dark = (await page.evaluate(COLLECT_SCHEME_SAMPLE)) as SchemeSample;
    assert.equal(light.samples.length, 6);
    assert.notEqual(light.signature, dark.signature);
    assert.equal(judgeDarkScheme(light, dark).status, 'PASS');

    await page.setContent('<!doctype html><body style="background:#fff;color:#000"><p>a</p><p>b</p><p>c</p><p>d</p><p>e</p></body>');
    await page.emulateMedia({ colorScheme: 'light' });
    const plainLight = (await page.evaluate(COLLECT_SCHEME_SAMPLE)) as SchemeSample;
    await page.emulateMedia({ colorScheme: 'dark' });
    const plainDark = (await page.evaluate(COLLECT_SCHEME_SAMPLE)) as SchemeSample;
    assert.equal(judgeDarkScheme(plainLight, plainDark).status, 'NOT_APPLICABLE');
  } finally {
    await browser?.close();
  }
});
