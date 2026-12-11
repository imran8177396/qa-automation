import fs from 'fs';
import path from 'path';
import { PATHS } from './lib/paths';
import { logError, logStep, logSuccess, logWarn } from './lib/logger';
import { runLocalBin } from './lib/run-command';
import { writeJson } from './discovery/write-json';
import { DEFAULT_FIXTURE_PORT, ensureFixtureChildProcess } from './testing/serve-fixture-site';
import { resolveUiTarget } from './lib/ui-target';
import { printCoverageSummary, runCoverage } from './coverage/run-coverage';
import { resolveVisualCli } from './visual/cli';
import { planVisualChecks } from './visual/applicability';
import { copyVisualEvidence } from './visual/evidence';
import { loadConfig } from './lib/load-config';
import {
  classifyCompulsoryPlaywrightBrowsers,
  launchedEnginesPassed,
  logClassifiedPlaywrightEngines,
  playwrightBrowsersToInstall,
  playwrightProjectArgs,
} from './lib/playwright-browsers';
import { QA_PLAYWRIGHT_SUITE_ENV, playwrightSuiteHtmlDir, playwrightSuiteResultsPath } from './lib/playwright-suites';
import { completePlaywrightSuite, preparePlaywrightSuite } from './lib/playwright-suite-summary';
import { applyCliWebsiteTarget, resolveConfiguredPlaywrightBaseUrl } from './lib/suite-origin';
import { classifyVisualBaseline } from './visual/baseline-outcome';
import { scanVisualBaselines } from './visual/missing-baselines';
import { loadPlaywrightJsonReport } from './lib/playwright-results';
import { stripWebsiteTargetArgs } from './orchestrator/resolve-url';

async function main(): Promise<void> {
  applyCliWebsiteTarget();
  const cli = resolveVisualCli(process.argv);
  const config = loadConfig();
  const target = resolveUiTarget(config);
  const started = preparePlaywrightSuite({
    suiteName: 'visual',
    targetUrl: target.url,
    configuredBaseUrl: resolveConfiguredPlaywrightBaseUrl(),
  });

  if (cli.updateBaselines) {
    logWarn('Baseline update approved — Playwright will write visual-baselines/. This is not the default compare path.');
  } else {
    logStep('Visual comparison (baselines are read-only unless you run test:visual:update)');
  }

  fs.mkdirSync(PATHS.reports.visual, { recursive: true });
  fs.mkdirSync(path.join(PATHS.root, 'test-results', 'visual'), { recursive: true });
  fs.mkdirSync(PATHS.visualBaselinesDir, { recursive: true });

  const requestedBrowsers = playwrightBrowsersToInstall();
  runLocalBin('playwright', ['install', ...requestedBrowsers]);
  const classified = classifyCompulsoryPlaywrightBrowsers(requestedBrowsers);
  const { executableBrowsers, skippedBrowsers } = classified;
  logClassifiedPlaywrightEngines(classified);

  let server: Awaited<ReturnType<typeof ensureFixtureChildProcess>> = null;
  if (target.isLoopback) {
    server = await ensureFixtureChildProcess(DEFAULT_FIXTURE_PORT);
    if (server) logSuccess(`Fixture site listening at ${server.url} (child process)`);
    else logWarn(`Fixture port ${DEFAULT_FIXTURE_PORT} already in use — assuming the visual target is running`);
  } else {
    logStep(`Visual suite target is live origin ${target.origin} — fixture site is not substituted`);
  }

  let passed = false;
  let evidenceFiles: string[] = [];
  const applicability = planVisualChecks();
  try {
    const args = ['test', `--config=${path.join(PATHS.root, 'playwright.visual.config.ts')}`];
    if (cli.updateBaselines) {
      args.push('--update-snapshots');
    }
    args.push(...stripWebsiteTargetArgs(cli.extraArgs));
    if (executableBrowsers.length > 0) {
      args.push(...playwrightProjectArgs(executableBrowsers));
    }

    const result =
      executableBrowsers.length === 0
        ? { status: 1 }
        : runLocalBin('playwright', args, {
            env: {
              ...process.env,
              QA_PLAYWRIGHT_BASE_URL: target.url,
              QA_PLAYWRIGHT_HEADLESS: process.env.QA_PLAYWRIGHT_HEADLESS ?? 'true',
              [QA_PLAYWRIGHT_SUITE_ENV]: 'visual',
            },
          });
    passed = launchedEnginesPassed(result.status, skippedBrowsers);
  } finally {
    if (server) await server.close();
    evidenceFiles = copyVisualEvidence();
  }

  const suiteSummary = completePlaywrightSuite(started, {
    passed,
    executedBrowsers: executableBrowsers,
    skippedBrowsers,
  });
  writeJson(path.join(PATHS.reports.visual, 'applicability.json'), {
    generatedAt: new Date().toISOString(),
    target: target.url,
    checks: applicability,
  });
  writeJson(path.join(PATHS.reports.visual, 'summary.json'), {
    generatedAt: new Date().toISOString(),
    target: target.url,
    targetOrigin: suiteSummary.targetOrigin,
    originStatus: suiteSummary.originStatus,
    updateBaselines: cli.updateBaselines,
    passed,
    resultsFile: playwrightSuiteResultsPath('visual'),
    htmlReport: playwrightSuiteHtmlDir('visual'),
    artifactsDir: path.join(PATHS.root, 'test-results', 'visual'),
    baselinesDir: PATHS.visualBaselinesDir,
    evidenceDir: path.join(PATHS.reports.visual, 'evidence'),
    evidenceFiles,
    applicability,
    applicableCount: applicability.filter((row) => row.status === 'APPLICABLE').length,
    notApplicableCount: applicability.filter((row) => row.status === 'NOT_APPLICABLE').length,
    baselinePolicy: {
      comparePathNeverWrites: true,
      updateSnapshotsConfig: 'none',
      approveFlagRequired: '--approve-baseline-update',
      npmCompare: 'test:visual',
      npmApprove: 'test:visual:update',
    },
    note: cli.updateBaselines
      ? 'Baselines were rewritten because --approve-baseline-update was passed.'
      : target.isLoopback
        ? 'Mismatches are failures. They are not written back to visual-baselines/. Target is the local fixture.'
        : 'A screenshot that does not match an approved baseline is FAIL. A missing baseline is BASELINE_MISSING and is not a release failure unless visual.requireMissingBaseline is true.',
    ...(() => {
      const requireMissingBaseline = config.visual?.requireMissingBaseline === true;
      const baseline = classifyVisualBaseline({
        compared: passed,
        baselinePresent: passed,
        matched: passed ? true : null,
        requireMissingBaseline,
      });
      const scan = scanVisualBaselines(
        loadPlaywrightJsonReport(playwrightSuiteResultsPath('visual')),
        requireMissingBaseline
      );
      // Only missing baselines failed, and policy does not require them: BASELINE_MISSING, not FAIL.
      const onlyMissingBaselines =
        !passed && !requireMissingBaseline && scan.missing.length > 0 && scan.otherFailureCount === 0;
      return {
        baselineOutcome: passed ? baseline.outcome : onlyMissingBaselines ? 'BASELINE_MISSING' : 'NEEDS_REVIEW',
        baselineOutcomeReason: passed
          ? baseline.reason
          : onlyMissingBaselines
            ? `${scan.missing.length} visual result(s) had no approved baseline. This is BASELINE_MISSING, not a product mismatch (visual.requireMissingBaseline is false).`
            : 'Playwright did not pass. Pixel comparison details were not classified as a product mismatch without a recorded baseline and actual image.',
        baselineReleaseFailure: passed ? false : requireMissingBaseline,
        baselineMissingCount: scan.missing.length,
        baselineOtherFailureCount: scan.otherFailureCount,
        baselinesMissing: scan.missing,
      };
    })(),
  });

  if (passed) logSuccess('Visual tests matched committed baselines');
  else logError('Visual tests failed — see reports/visual/ and test-results/visual/ (baselines were not updated)');

  if (fs.existsSync(PATHS.pageMapFile) || fs.existsSync(playwrightSuiteResultsPath('visual'))) {
    logStep('Updating coverage from visual execution evidence');
    printCoverageSummary(runCoverage());
  }

  if (!passed) process.exit(1);
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
