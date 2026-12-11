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
import { engineProjects } from './scripts/cross-browser/projects';
import {
  PLAYWRIGHT_FAILURE_ARTIFACTS,
  playwrightAllureReporterConfig,
  playwrightHtmlReporterConfig,
  playwrightJsonReporterConfig,
  resolvePlaywrightSuiteNameFromEnv,
} from './scripts/lib/playwright-suites';
import { accessibilityGlobalTimeoutMs, activePlaywrightLimits } from './scripts/orchestrator/fast-mode';
import { playwrightSessionUseOptions } from './scripts/lib/playwright-session-use';

const rootDir = __dirname;
const generatedEnvPath = path.join(rootDir, 'config', 'generated.env');
const capturedUrls = captureShellPlaywrightUrls();
if (fs.existsSync(generatedEnvPath)) dotenv.config({ path: generatedEnvPath });

const suiteName = resolvePlaywrightSuiteNameFromEnv('accessibility');
const config = loadConfig();

/**
 * Full-run waits. A live page is often 4–6s; axe needs headroom past the old 60s
 * test cap, which was failing slow checks and then losing the results file when
 * the 60-minute stage cap killed the process. `--fast` uses the shorter limits
 * in scripts/orchestrator/fast-mode.ts.
 */
const resolvedBaseUrl = resolveConfiguredPlaywrightBaseUrl({
  capturedEnvUrl: capturedUrls.capturedEnvUrl,
  capturedWebsiteUrl: capturedUrls.capturedWebsiteUrl,
  configBaseUrl: configFallbackPlaywrightBaseUrl(config),
});

const limits = activePlaywrightLimits({
  testTimeoutMs: 120_000,
  expectTimeoutMs: 20_000,
  actionTimeoutMs: 20_000,
  navigationTimeoutMs: 45_000,
});

export default defineConfig({
  testDir: './tests/e2e/accessibility',
  testMatch: '**/*.spec.ts',
  outputDir: 'test-results/accessibility',
  // 2 local workers, 1 on CI. More than that stampedes a slow origin.
  // Tests are not skipped.
  workers: process.env.CI ? 1 : 2,
  retries: 0,
  timeout: limits.testTimeoutMs,
  globalTimeout: accessibilityGlobalTimeoutMs(),
  expect: { timeout: limits.expectTimeoutMs },
  forbidOnly: !!process.env.CI,
  reporter: [
    ['list'],
    ['html', playwrightHtmlReporterConfig(suiteName)],
    ['json', playwrightJsonReporterConfig(suiteName)],
    ['allure-playwright', playwrightAllureReporterConfig(suiteName)],
  ],
  use: {
    baseURL: resolvedBaseUrl,
    ...playwrightSessionUseOptions(resolvedBaseUrl),
    headless: getEnv('QA_PLAYWRIGHT_HEADLESS', 'true') === 'true',
    testIdAttribute: config.playwright.testIdAttribute ?? 'data-testid',
    ...PLAYWRIGHT_FAILURE_ARTIFACTS,
    // Trace/video teardown hung this suite the same way it hung responsive.
    trace: 'off',
    video: 'off',
    actionTimeout: limits.actionTimeoutMs,
    navigationTimeout: limits.navigationTimeoutMs,
  },
  projects: engineProjects(),
});
