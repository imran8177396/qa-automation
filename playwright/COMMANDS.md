# Playwright commands used by this engine

Specs do not paste raw Playwright calls. Page objects in `pages/` and runners under `scripts/` call the API. Run everything from Command Prompt in `D:\SQA\qa-automation`.

## Run and report

```bat
npm run test:e2e
npm run test:e2e:headed
npm run test:e2e:debug
npm run test:e2e:report
npm run test:e2e:cross-browser
npm run test:visual
npm run test:visual:update
npm run test:responsive
npm run test:accessibility
npm run test:workflows
npm run report:playwright
npm run qa:all -- --url https://example.com/
```

Configs: `playwright.config.ts`, `playwright.visual.config.ts`, `playwright.responsive.config.ts`, `playwright.accessibility.config.ts`, `playwright.workflows.config.ts`, `playwright.performance.config.ts`.

Browsers are Chromium, Firefox, and WebKit. Local retries are 0. CI retries default to 2. A pass that needed a retry stays flaky. It is not recorded as a first-attempt pass.

## Browser and navigation

| Poster-style call | Where this engine does it |
| --- | --- |
| `chromium.launch()` | Discovery, login, and fixture checks |
| `browser.newContext()` / `newPage()` | Auth session and discovery crawl |
| `page.goto(url, { waitUntil: 'domcontentloaded' })` | `BasePage.goto`, `DiscoveredPage.open` |
| `page.reload()` | Not a generated action |
| `browser.close()` | After discovery and auth sessions |

Generated checks do not call `page.goto` themselves. They call `discoveredPage.open(url)`.

## Locators

| Call | Where |
| --- | --- |
| `getByRole('heading' \| 'link' \| 'navigation' \| 'button')` | `BasePage`, accessibility page |
| `getByRole('link' \| 'button', { name })` | `BasePage.link`, login and logout checks |
| `getByLabel('Name')` | `ContactForm` and other form components |
| `getByTestId(...)` | Only when the page exposes a stable test id |
| `page.locator(selector)` | Fallback for a selector discovery already recorded |

Selector repair may propose `getByRole` or `getByLabel`. It does not edit `pages/` unless you apply that proposal yourself.

## Actions

| Call | Where |
| --- | --- |
| `locator.click()` | `DiscoveredPage.clickLink` and button checks that are not submits |
| `locator.fill(value)` | `DiscoveredPage.fillWithoutSubmit` |
| `locator.blur()` | After a fill, so validation runs without submitting |
| `keyboard.press('Tab')` and `keyboard.type(...)` | `AccessibilityPage` keyboard checks |
| `selectOption` | Discovered `<select>` checks, no form submit |

Generated checks never submit a form and never click a destructive control.

## Assertions

| Call | Where |
| --- | --- |
| `expect(locator).toBeVisible()` | Page ready, headings, controls |
| `expect(locator).toBeEnabled()` / `toBeEditable()` | Discovered controls |
| `expect(page).not.toHaveTitle('')` | `DiscoveredPage.expectPageReady` |
| `expect(response.ok()).toBeTruthy()` | Navigation in `BasePage.goto` |
| `toHaveAttribute('href', ...)` | Link target checks |
| `toHaveScreenshot(name)` | `VisualPage` only |

## Waits, screenshots, traces

| Call | Setting |
| --- | --- |
| `waitForLoadState('domcontentloaded')` | After navigation and before visual capture |
| `toHaveScreenshot` | Visual suite. Missing baseline files fail until you run `npm run test:visual:update` on an approved target |
| Screenshot / video / trace | `only-on-failure` or `retain-on-failure` in the Playwright suite helper |

`waitForTimeout` is not used. Playwright auto-wait is the wait.

## Not part of the generated suite

These appear on general Playwright posters and are not commands this engine issues during discovery-generated tests:

- `setInputFiles` uploads
- drag-and-drop
- alert `accept` / `dismiss` as a product action
- frame hopping, unless a future page object needs it
- network `route` mocking of the site under test
- `npx playwright test` as the day-to-day entry point

Use the `npm run` commands above so the orchestrator, auth session, and reports stay in one path.
