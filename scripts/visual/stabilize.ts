import type { Page } from '@playwright/test';

const FONT_SETTLE_MS = 3000;

/**
 * Wait for webfonts, but do not hang on `document.fonts.ready`.
 * Some live origins never resolve that promise, which burned the whole test timeout.
 */
export async function settleDocumentFonts(page: Page, budgetMs = FONT_SETTLE_MS): Promise<void> {
  await page.evaluate(
    (ms) =>
      Promise.race([
        document.fonts.ready.then(() => undefined),
        new Promise<void>((resolve) => {
          setTimeout(resolve, ms);
        }),
      ]),
    budgetMs
  );
}

/**
 * Reduce screenshot flake from animation, caret blink, and webfont swap.
 * Does not hide application content or invent a different layout.
 */
export async function stabilizeForVisual(page: Page): Promise<void> {
  await page.addStyleTag({
    content: `
      *, *::before, *::after {
        animation-duration: 0s !important;
        animation-delay: 0s !important;
        transition-duration: 0s !important;
        transition-delay: 0s !important;
        caret-color: transparent !important;
      }
    `,
  });
  await settleDocumentFonts(page);
  await page.waitForLoadState('domcontentloaded');
}
