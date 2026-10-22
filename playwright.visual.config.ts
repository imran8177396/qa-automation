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
const suiteName = resolvePlaywrightSuiteNameFromEnv('visual');
const resolvedBaseUrl = resolveConfiguredPlaywrightBaseUrl({
  capturedEnvUrl: capturedUrls.capturedEnvUrl,
  capturedWebsiteUrl: capturedUrls.capturedWebsiteUrl,
  configBaseUrl: configFallbackPlaywrightBaseUrl(loadConfig()),
});

const limits = activePlaywrightLimits({
  testTimeoutMs: 120_000,
  expectTimeoutMs: 15_000,
  actionTimeoutMs: 15_000,
  navigationTimeoutMs: 35_000,
});

/**
 * Visual suite is isolated from functional e2e:
 * - Chromium + Firefox + WebKit (desktop engines — not iOS Safari / Android Chrome)
 * - committed baselines under visual-baselines/{platform}/{projectName}/
 * - updateSnapshots: 'none' — a mismatch never becomes the new baseline
 */
export default defineConfig({
  testDir: './tests/e2e/visual',
  testMatch: '**/*.spec.ts',
  outputDir: 'test-results/visual',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: limits.testTimeoutMs,
  expect: {
    timeout: limits.expectTimeoutMs,
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      maxDiffPixelRatio: 0.01,
    },
  },
  updateSnapshots: 'none',
  snapshotPathTemplate: './visual-baselines/{platform}/{projectName}/{arg}{ext}',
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
    testIdAttribute: loadConfig().playwright.testIdAttribute ?? 'data-testid',
    ...PLAYWRIGHT_FAILURE_ARTIFACTS,
    video: 'off',
    actionTimeout: limits.actionTimeoutMs,
    navigationTimeout: limits.navigationTimeoutMs,
    colorScheme: 'light',
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
  },
  projects: engineProjects({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
  }),
});
