import { expect, type Page } from '@playwright/test';
import { test } from '../../../fixtures/qa-test';
import { resolveAccessibilityPages } from '../../../scripts/accessibility/pages';

const PAGES = resolveAccessibilityPages();

/**
 * The site renders client-side: for a few seconds the DOM is only a loading skeleton with no links. Measuring then
 * would report the skeleton, not the page, so wait until the first link exists (never fails the test by itself).
 */
async function waitForRenderedPage(page: Page): Promise<void> {
  await page
    .locator('a[href]')
    .first()
    .waitFor({ state: 'attached', timeout: 20_000 })
    .catch(() => undefined);
  await page.waitForTimeout(300);
}

/**
 * Accessibility edge cases that read the live page and never submit a form: reflow at 320px, text spacing,
 * reduced motion, focus not hidden behind fixed chrome, keyboard traps, and page language / title.
 * Each check measures what the browser reports; a failure names the offending elements. Emulated settings
 * (viewport, media features) approximate user settings — they are not a real assistive-technology run.
 */
test.describe('accessibility edge cases @accessibility', () => {
  for (const pageDef of PAGES) {
    test(`${pageDef.name} reflows at 320px without horizontal scrolling`, async ({ page, openAccessibility }) => {
      await openAccessibility(pageDef);
      await waitForRenderedPage(page);
      await page.setViewportSize({ width: 320, height: 640 });
      await page.waitForTimeout(400);
      const overflow = await page.evaluate(() => {
        const width = document.documentElement.clientWidth;
        const offenders = [...document.body.querySelectorAll('*')]
          .map((el) => ({ el, box: el.getBoundingClientRect() }))
          .filter(({ box }) => box.width > 0 && box.right > width + 1)
          .slice(0, 5)
          .map(({ el, box }) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} right=${Math.round(box.right)}`);
        return { scrollWidth: document.documentElement.scrollWidth, width, offenders };
      });
      expect(
        overflow.scrollWidth,
        `scrollWidth ${overflow.scrollWidth} exceeds the 320px viewport (WCAG 1.4.10). Wider elements: ${overflow.offenders.join('; ') || 'none listed'}`
      ).toBeLessThanOrEqual(overflow.width + 1);
    });

    test(`${pageDef.name} survives WCAG text spacing`, async ({ page, openAccessibility }) => {
      await openAccessibility(pageDef);
      await waitForRenderedPage(page);
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.addStyleTag({
        content:
          '*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}',
      });
      await page.waitForTimeout(400);
      const result = await page.evaluate(() => {
        const width = document.documentElement.clientWidth;
        const clipped = [...document.body.querySelectorAll('*')]
          .filter((el) => {
            const cs = getComputedStyle(el);
            const hasOwnText = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0);
            if (!hasOwnText || cs.overflowY !== 'hidden' || cs.height === 'auto') return false;
            if (cs.getPropertyValue('-webkit-line-clamp') && cs.getPropertyValue('-webkit-line-clamp') !== 'none') return false;
            return el.scrollHeight > el.clientHeight + 2 && el.clientHeight > 2; // <=2px tall is a visually hidden (screen-reader-only) label
          })
          .slice(0, 5)
          .map((el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${(el.textContent ?? '').trim().slice(0, 40)}"`);
        return { scrollWidth: document.documentElement.scrollWidth, width, clipped };
      });
      expect(result.scrollWidth, 'text spacing introduced horizontal scrolling (WCAG 1.4.12)').toBeLessThanOrEqual(result.width + 1);
      expect(result.clipped, `text is clipped when spacing is increased (WCAG 1.4.12): ${result.clipped.join('; ')}`).toEqual([]);
    });

    test(`${pageDef.name} honours prefers-reduced-motion`, async ({ page, openAccessibility }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openAccessibility(pageDef);
      await waitForRenderedPage(page);
      await page.waitForTimeout(1200);
      const running = await page.evaluate(() =>
        document
          .getAnimations()
          .filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations === Infinity)
          .slice(0, 5)
          .map((a) => {
            const target = (a.effect as KeyframeEffect | null)?.target as Element | null;
            const name = (a as CSSAnimation).animationName ?? 'animation';
            return `${name} on ${target?.tagName.toLowerCase() ?? 'unknown'}${target?.id ? `#${target.id}` : ''}`;
          })
      );
      expect(running, `looping animations still run with prefers-reduced-motion: reduce (WCAG 2.3.3 / 2.2.2): ${running.join('; ')}`).toEqual([]);
    });

    test(`${pageDef.name} keeps keyboard focus visible and not hidden behind fixed chrome`, async ({ page, openAccessibility }) => {
      await openAccessibility(pageDef);
      await waitForRenderedPage(page);
      const problems: string[] = [];
      let focusedElements = 0;
      for (let i = 0; i < 15; i += 1) {
        await page.keyboard.press('Tab');
        const state = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el === document.body) return null;
          const box = el.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) return null;
          const label = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${(el.textContent ?? el.getAttribute('aria-label') ?? '').trim().slice(0, 30)}"`;
          const inViewport = box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth;
          const x = Math.min(Math.max(box.left + box.width / 2, 0), innerWidth - 1);
          const y = Math.min(Math.max(box.top + box.height / 2, 0), innerHeight - 1);
          const top = document.elementFromPoint(x, y);
          const covered = inViewport && !!top && top !== el && !el.contains(top) && !top.contains(el);
          return { label, inViewport, covered };
        });
        if (!state) continue;
        focusedElements += 1;
        if (!state.inViewport) problems.push(`${state.label} is focused outside the viewport`);
        else if (state.covered) problems.push(`${state.label} is covered by another element`);
      }
      expect(focusedElements, 'Tab never moved focus onto a visible element').toBeGreaterThan(0);
      expect(problems, `focused element is not visible (WCAG 2.4.11): ${problems.slice(0, 5).join('; ')}`).toEqual([]);
    });

    test(`${pageDef.name} has no keyboard trap`, async ({ page, openAccessibility }) => {
      await openAccessibility(pageDef);
      await waitForRenderedPage(page);
      const seen = new Set<string>();
      let last = '';
      let repeats = 0;
      let longestRepeat = 0;
      for (let i = 0; i < 40; i += 1) {
        await page.keyboard.press('Tab');
        const id = await page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body) return 'body';
          return `${el.tagName}#${el.id}.${el.getAttribute('href') ?? el.getAttribute('aria-label') ?? (el.textContent ?? '').trim().slice(0, 20)}`;
        });
        seen.add(id);
        repeats = id === last ? repeats + 1 : 1;
        longestRepeat = Math.max(longestRepeat, repeats);
        last = id;
      }
      expect(longestRepeat, `focus stayed on "${last}" for ${longestRepeat} consecutive Tab presses (WCAG 2.1.2)`).toBeLessThan(6);
      expect(seen.size, `only ${seen.size} distinct element(s) took focus in 40 Tab presses`).toBeGreaterThan(1);
    });

    test(`${pageDef.name} declares a language and a title`, async ({ page, openAccessibility }) => {
      await openAccessibility(pageDef);
      await waitForRenderedPage(page);
      const meta = await page.evaluate(() => ({ lang: document.documentElement.getAttribute('lang') ?? '', title: document.title.trim() }));
      expect(meta.lang, 'html element needs a valid lang attribute (WCAG 3.1.1)').toMatch(/^[A-Za-z]{2,3}(-[A-Za-z0-9]+)*$/);
      expect(meta.title.length, 'page needs a non-empty <title> (WCAG 2.4.2)').toBeGreaterThan(0);
    });
  }
});
