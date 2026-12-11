import fs from 'fs';
import path from 'path';
import { chromium, type Browser } from '@playwright/test';
import { PATHS } from '../lib/paths';
import { loadConfig } from '../lib/load-config';
import { resolveConfiguredPlaywrightBaseUrl } from '../lib/suite-origin';
import { writeJson, readJsonIfExists } from '../discovery/write-json';
import { logStep, logSuccess, logWarn } from '../lib/logger';
import { isPlaywrightBrowserInstalled, MISSING_CHROMIUM_UNIT_REASON } from '../lib/playwright-browsers';
import { envCredentialProvider } from './credentials';
import { readAuthenticationOrchestration } from '../orchestrator/authentication-integration';
import {
  buildBlockedSessionLifecycleReport,
  buildNotApplicableSessionLifecycleReport,
  canSafelyExecuteLogout,
  runSessionLifecycleChecks,
} from './session-lifecycle-runner';
import type { SessionLifecycleReport } from './session-lifecycle-types';

export const SESSION_LIFECYCLE_FILE = 'session-lifecycle.json';
export const SESSION_LIFECYCLE_SUMMARY_FILE = 'summary.json';

function authReportsDir(): string {
  return path.join(PATHS.reports.root, 'auth');
}

function resolveBaseURL(): string | null {
  const fromEnv = resolveConfiguredPlaywrightBaseUrl()?.trim();
  if (fromEnv) return fromEnv;
  const config = loadConfig();
  const fromConfig = (config.urls?.website ?? '').trim();
  return fromConfig || null;
}

export async function runSessionLifecycleStage(browser?: Browser): Promise<SessionLifecycleReport> {
  const baseURL = resolveBaseURL();
  const orchestration = readAuthenticationOrchestration();
  const outDir = authReportsDir();
  fs.mkdirSync(outDir, { recursive: true });

  if (!baseURL) {
    const report = buildBlockedSessionLifecycleReport({
      baseURL: null,
      reason: 'No base URL configured — session lifecycle was not executed.',
    });
    writeSessionLifecycleArtifacts(outDir, report);
    return report;
  }

  if (orchestration && !orchestration.authenticationRequired) {
    const report = buildNotApplicableSessionLifecycleReport({
      baseURL,
      reason: `Authentication NOT_REQUIRED for this target (case ${orchestration.caseId}) — session lifecycle is not applicable.`,
    });
    writeSessionLifecycleArtifacts(outDir, report);
    return report;
  }

  const fixtureHost = canSafelyExecuteLogout(baseURL);
  if (
    orchestration?.authenticationRequired &&
    !orchestration.loginSucceeded &&
    !fixtureHost
  ) {
    const report = buildBlockedSessionLifecycleReport({
      baseURL,
      reason: orchestration.protectedTesting.reason,
    });
    writeSessionLifecycleArtifacts(outDir, report);
    return report;
  }

  const creds = envCredentialProvider().credentials();
  if (!creds && !fixtureHost) {
    const report = buildBlockedSessionLifecycleReport({
      baseURL,
      reason: 'Credentials unavailable and target is not a safe fixture host — session lifecycle not executed.',
    });
    writeSessionLifecycleArtifacts(outDir, report);
    return report;
  }

  if (!isPlaywrightBrowserInstalled('chromium')) {
    const report = buildBlockedSessionLifecycleReport({
      baseURL,
      reason: MISSING_CHROMIUM_UNIT_REASON,
    });
    writeSessionLifecycleArtifacts(outDir, report);
    return report;
  }

  const ownsBrowser = !browser;
  const activeBrowser = browser ?? (await chromium.launch({ timeout: 45000 }));
  try {
    const report = await runSessionLifecycleChecks(activeBrowser, {
      baseURL,
      credentials: creds,
      allowSafeLogout: canSafelyExecuteLogout(baseURL),
    });
    writeSessionLifecycleArtifacts(outDir, report);
    return report;
  } finally {
    if (ownsBrowser) await activeBrowser.close().catch(() => undefined);
  }
}

function writeSessionLifecycleArtifacts(outDir: string, report: SessionLifecycleReport): void {
  writeJson(path.join(outDir, SESSION_LIFECYCLE_FILE), report);
  writeJson(path.join(outDir, SESSION_LIFECYCLE_SUMMARY_FILE), {
    generatedAt: report.generatedAt,
    passCount: report.passCount,
    failCount: report.failCount,
    notTestedCount: report.notTestedCount,
    safeLogoutExecuted: report.safeLogoutExecuted,
    scenarios: report.scenarios.map((row) => ({
      id: row.id,
      status: row.status,
      reason: row.reason,
    })),
  });
}

export function readSessionLifecycleReport(): SessionLifecycleReport | null {
  return readJsonIfExists<SessionLifecycleReport>(path.join(authReportsDir(), SESSION_LIFECYCLE_FILE));
}

export async function ensureSessionLifecycleForCoverage(): Promise<SessionLifecycleReport | null> {
  const existing = readSessionLifecycleReport();
  if (existing?.generatedAt) return existing;
  try {
    return await runSessionLifecycleStage();
  } catch (error) {
    logWarn(
      `Session lifecycle stage failed: ${error instanceof Error ? error.message : String(error)}`
    );
    return null;
  }
}

async function main(): Promise<void> {
  logStep('Session lifecycle (authentication)');
  const report = await runSessionLifecycleStage();
  if (report.failCount > 0) {
    logWarn(
      `Session lifecycle recorded ${report.failCount} FAIL scenario(s) — see reports/auth/${SESSION_LIFECYCLE_FILE}`
    );
  } else {
    logSuccess(`reports/auth/${SESSION_LIFECYCLE_FILE} (${report.passCount} PASS, ${report.notTestedCount} NOT_TESTED)`);
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
