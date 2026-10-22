import { type Page, type Locator, expect } from '@playwright/test';
import { activeTargetPolicy } from '../scripts/core/target-policy/runtime';
import { assertNavigationAllowed } from '../scripts/core/target-policy/policy';

/**
 * Shared navigation and assertions for Page Objects.
 * Specs should not call page.goto / raw locators when a page object exists.
 */
export class BasePage {
  constructor(protected readonly page: Page) {}

  async goto(path = '/'): Promise<void> {
    const policy = activeTargetPolicy();
    if (policy) assertNavigationAllowed(path, policy);
    else if (/^https?:\/\//i.test(path)) {
      throw new Error('Navigation to an absolute URL requires a validated target policy.');
    }
    const response = await this.page.goto(path, { waitUntil: 'domcontentloaded' });
    expect(response, `expected a response for ${path}`).not.toBeNull();
    expect(response!.ok(), `${path} should return a successful status`).toBeTruthy();
    if (policy) assertNavigationAllowed(this.page.url(), policy);
  }

  async expectHeadingVisible(): Promise<void> {
    await expect(this.heading).toBeVisible();
  }

  get heading(): Locator {
    return this.page.getByRole('heading', { level: 1 }).first();
  }

  get firstLink(): Locator {
    return this.page.getByRole('link').first();
  }

  /** Navigation landmark by role, so page objects do not fall back to `locator('nav')`. */
  get navigation(): Locator {
    return this.page.getByRole('navigation').first();
  }

  /** Link by accessible name — stable across markup changes that keep the label. */
  link(name: string | RegExp): Locator {
    return this.page.getByRole('link', { name });
  }
}
