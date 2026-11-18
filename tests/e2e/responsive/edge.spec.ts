import { test, expect } from '../../../fixtures/qa-test';
import type { Page } from '@playwright/test';
import { RESPONSIVE_CHECK_PREFIX } from '../../../scripts/failures/root-cause';
import { resolveResponsivePages } from '../../../scripts/responsive/pages';

const RESPONSIVE_PAGES = resolveResponsivePages();

/**
 * Same step / soft-failure convention as responsive.spec.ts: one failed check does not stop the later ones, and each
 * finished check adds a `responsive-check` annotation (a check missing from a timed-out test never ran).
 */
async function check(name: string, body: () => Promise<void>): Promise<void> {
  let passed = true;
  await test.step(name, async () => {
    try {
      await body();
    } catch (error) {
      passed = false;
      const detail = (error instanceof Error ? error.message : String(error))
        .replace(/\u001b\[[0-9;]*m/g, '')
        .replace(/^Error:\s*/, '');
      expect.soft(false, `${RESPONSIVE_CHECK_PREFIX}${name}\n${detail}`).toBeTruthy();
    }
  });
  test.info().annotations.push({ type: 'responsive-check', description: `${name}: ${passed ? 'PASSED' : 'FAILED'}` });
}

/** The site renders client-side; measure the page, not its loading skeleton. */
async function waitForRenderedPage(page: Page): Promise<void> {
  await page
    .locator('a[href]')
    .first()
    .waitFor({ state: 'attached', timeout: 20_000 })
    .catch(() => undefined);
  await page.waitForTimeout(300);
}

// Evaluated in the page as plain strings so no transpiler helper is injected into the browser.
const SMALL_TEXT = `(() => {
  const out = [];
  for (const el of document.body.querySelectorAll('*')) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent || '').trim().length > 1);
    if (!own) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.right < 0 || r.left > innerWidth) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const size = parseFloat(cs.fontSize);
    if (size < 12) out.push(el.tagName.toLowerCase() + ' "' + (el.textContent || '').trim().slice(0, 30) + '" ' + size + 'px');
  }
  return out.slice(0, 5);
})()`;

const LARGE_FIXED = `(() => {
  const area = innerWidth * innerHeight;
  const out = [];
  for (const el of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
    if (cs.visibility === 'hidden' || cs.display === 'none' || cs.pointerEvents === 'none') continue;
    const r = el.getBoundingClientRect();
    const w = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    const share = (w * h) / area;
    if (share > 0.35) out.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + ' covers ' + Math.round(share * 100) + '% of the viewport');
  }
  return out.slice(0, 5);
})()`;

const DISTORTED_IMAGES = `(() => {
  const out = [];
  for (const img of document.images) {
    if (!img.complete || !img.naturalWidth || !img.naturalHeight) continue;
    const r = img.getBoundingClientRect();
    if (r.width < 24 || r.height < 24) continue;
    const fit = getComputedStyle(img).objectFit;
    if (fit !== 'fill') continue;
    const drift = Math.abs(r.width / r.height / (img.naturalWidth / img.naturalHeight) - 1);
    if (drift > 0.08) out.push((img.getAttribute('alt') || img.getAttribute('src') || 'image').slice(0, 40) + ' stretched ' + Math.round(drift * 100) + '%');
  }
  return out.slice(0, 5);
})()`;

const CLIPPED_TEXT = `(() => {
  const out = [];
  for (const el of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if (cs.overflowX !== 'hidden' || cs.textOverflow === 'ellipsis') continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent || '').trim().length > 1);
    if (!own || el.clientWidth <= 2) continue; // <=2px wide is a visually hidden (screen-reader-only) label, not clipped text
    const r = el.getBoundingClientRect();
    if (r.right < 0 || r.left > innerWidth) continue;
    if (el.scrollWidth > el.clientWidth + 2) out.push(el.tagName.toLowerCase() + ' "' + (el.textContent || '').trim().slice(0, 30) + '" scrollWidth=' + el.scrollWidth + ' clientWidth=' + el.clientWidth);
  }
  return out.slice(0, 5);
})()`;

const VIEWPORT_META = `(() => {
  const m = document.querySelector('meta[name="viewport"]');
  return m ? m.getAttribute('content') || '' : null;
})()`;

/**
 * Responsive edge cases at every emulated viewport: small text, oversized fixed overlays, stretched images, clipped
 * text, and a viewport meta that blocks zoom. Read-only; nothing is submitted. Emulated viewport, not a real device.
 */
test.describe('responsive edge cases @responsive', () => {
  for (const pageDef of RESPONSIVE_PAGES) {
    test(`${pageDef.name} responsive edge cases`, async ({ page, openResponsive }) => {
      await openResponsive(pageDef);
      await waitForRenderedPage(page);

      await check('body text is at least 12px', async () => {
        const small = await page.evaluate<string[]>(SMALL_TEXT);
        expect(small, `text smaller than 12px: ${small.join('; ')}`).toEqual([]);
      });

      await check('no fixed or sticky element covers more than 35% of the viewport', async () => {
        const large = await page.evaluate<string[]>(LARGE_FIXED);
        expect(large, `oversized fixed element: ${large.join('; ')}`).toEqual([]);
      });

      await check('images are not stretched out of proportion', async () => {
        const stretched = await page.evaluate<string[]>(DISTORTED_IMAGES);
        expect(stretched, `distorted image: ${stretched.join('; ')}`).toEqual([]);
      });

      await check('text is not clipped horizontally', async () => {
        const clipped = await page.evaluate<string[]>(CLIPPED_TEXT);
        expect(clipped, `clipped text: ${clipped.join('; ')}`).toEqual([]);
      });

      await check('viewport meta does not block zoom', async () => {
        const meta = await page.evaluate<string | null>(VIEWPORT_META);
        if (meta === null) return;
        expect(meta, 'viewport meta disables pinch zoom (WCAG 1.4.4)').not.toMatch(/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/i);
      });
    });
  }
});
