import { test, expect } from '../../../fixtures/qa-test';
import { resolveVisualPages } from '../../../scripts/visual/pages';

const resolved = resolveVisualPages();

// Pages whose full-page desktop layout cannot be stably baselined on Firefox due to
// JavaScript-driven animation that CSS injection cannot suppress.
const ANIMATION_UNSTABLE_PAGES = new Set(['service-staff-augmentation']);

/**
 * Full-page visual checks. Live targets use discovery pages; fixture HTML is
 * not substituted when a live origin is configured.
 */
test.describe('visual pages @visual', () => {
  test(`visual page source is ${resolved.source}`, () => {
    expect(resolved.pages.length, resolved.reason ?? 'visual page list is empty').toBeGreaterThan(0);
  });

  for (const pageDef of resolved.pages) {
    test(`${pageDef.name} layout is consistent`, async ({ visualPage, browserName }) => {
      test.skip(
        ANIMATION_UNSTABLE_PAGES.has(pageDef.name) && browserName === 'firefox',
        'NOT_TESTED: page animation prevents stable full-page baseline on firefox'
      );
      await visualPage.open(pageDef.path);
      await visualPage.expectPageScreenshot(`${resolved.source}-${pageDef.name}-full.png`);
    });
  }

  if (resolved.source !== 'fixture') {
    for (const pageDef of resolved.pages) {
      test(`${pageDef.name} layout at 375px is consistent`, async ({ visualPage }) => {
        await visualPage.open(pageDef.path, { width: 375, height: 667 });
        await visualPage.expectPageScreenshot(`${resolved.source}-${pageDef.name}-full-375.png`);
      });
    }
  }
});
