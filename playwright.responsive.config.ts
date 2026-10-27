import { defineConfig } from '@playwright/test';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { getEnv } from './utils/env';
import { loadConfig } from './scripts/lib/load-config';
import {
  captureShellPlaywrightUrls,
  configFallbackPlaywrightBaseUrl,
  resolveConfiguredPlaywrightBaseUrl,
} from './scripts/lib/suite-origin';
import { responsiveEngineProjects } from './scripts/responsive/viewports';
import {
  PLAYWRIGHT_FAILURE_ARTIFACTS,
  playwrightAllureReporterConfig,
  playwrightHtmlReporterConfig,
  playwrightJsonReporterConfig,
  resolvePlaywrightSuiteNameFromEnv,
} from './scripts/lib/playwright-suites';
import { activePlaywrightLimits } from './scripts/orchestrator/fast-mode';
import { playwrightSessionUseOptions } from './scripts/lib/playwright-session-use';

const rootDir = __dirname;
const generatedEnvPath = path.join(rootDir, 'config', 'generated.env');
const capturedUrls = captureShellPlaywrightUrls();

if (fs.existsSync(generatedEnvPath)) {
  dotenv.config({ path: generatedEnvPath });
}

const headlessOverride = getEnv('QA_PLAYWRIGHT_HEADLESS');
const headless = headlessOverride !== '' ? headlessOverride === 'true' : true;
const suiteName = resolvePlaywrightSuiteNameFromEnv('responsive');
const resolvedBaseUrl = resolveConfiguredPlaywrightBaseUrl({
  capturedEnvUrl: capturedUrls.capturedEnvUrl,
  capturedWebsiteUrl: capturedUrls.capturedWebsiteUrl,
  configBaseUrl: configFallbackPlaywrightBaseUrl(loadConfig()),
});

const limits = activePlaywrightLimits({
  // One test per page runs 8 checks. The theoretical worst case (45s load + 8 × 20s) exceeds this
  // limit; a page that hits it is recorded as a timed-out failure, never as a pass.
  testTimeoutMs: 120_000,
  expectTimeoutMs: 20_000,
  actionTimeoutMs: 20_000,
  navigationTimeoutMs: 45_000,
});

/**
 * Responsive suite is isolated from functional e2e and from visual baselines.
 * Projects are form-factor emulated viewports × Chromium / Firefox / WebKit
 * via Playwright `use.viewport` + `page.setViewportSize`. This is not a real
 * device, not iOS Safari, and not Android Chrome. Named Playwright device
 * profiles (iPhone / Pixel) are intentionally not used.
 */
export default defineConfig({
  testDir: './tests/e2e/responsive',
  testMatch: '**/*.spec.ts',
  outputDir: 'test-results/responsive',
  fullyParallel: true,
  // Live sites (4–6s navigations) + 12 engine×viewport projects: more than 1–2
  // workers previously stacked Firefox setViewportSize/navigation hangs into
  // uniform 60s test timeouts. Cap workers; CI stays serial.
  workers: process.env.CI ? 1 : 2,
  forbidOnly: !!process.env.CI,
  retries: 0,
  // Slow live origin headroom (pages often 4–6s); assertions stay unchanged.
  timeout: limits.testTimeoutMs,
  expect: { timeout: limits.expectTimeoutMs },
  reporter: [
    ['list'],
    ['html', playwrightHtmlReporterConfig(suiteName)],
    ['json', playwrightJsonReporterConfig(suiteName)],
    ['allure-playwright', playwrightAllureReporterConfig(suiteName)],
  ],
  use: {
    baseURL: resolvedBaseUrl,
    ...playwrightSessionUseOptions(resolvedBaseUrl),
    headless,
    ...PLAYWRIGHT_FAILURE_ARTIFACTS,
    // Override retain-on-failure video/trace — prior hangs were teardown-related.
    trace: 'off',
    video: 'off',
    actionTimeout: limits.actionTimeoutMs,
    navigationTimeout: limits.navigationTimeoutMs,
    colorScheme: 'light',
  },
  projects: responsiveEngineProjects(),
});
