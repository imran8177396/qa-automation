/**
 * PR CI only: run `npm run test:e2e` against the local fixture site, then decide the step result with
 * the expected-defects gate (see expected-fixture-defects.ts). Refuses to run unless
 * QA_TARGET_PROFILE=fixture, so it can never soften a real-site run.
 */
import fs from 'fs';
import { logError, logStep, logSuccess } from '../lib/logger';
import { playwrightSuiteResultsPath, type PlaywrightSuiteName } from '../lib/playwright-suites';
import { loadPlaywrightJsonReport } from '../lib/playwright-results';
import { resolveNpmCommand, runCommand } from '../lib/run-command';
import { TARGET_PROFILE_ENV } from '../core/target-policy/runtime';
import { evaluateFixtureRun, formatFixtureGate, loadExpectedFixtureDefects } from './expected-fixture-defects';

const SUITES: PlaywrightSuiteName[] = ['e2e', 'generated-check'];

function main(): number {
  if (process.env[TARGET_PROFILE_ENV]?.trim().toLowerCase() !== 'fixture') {
    logError(`test:e2e:fixture-ci runs only with ${TARGET_PROFILE_ENV}=fixture (PR CI). Use npm run test:e2e for a real target.`);
    return 1;
  }
  const npm = resolveNpmCommand();
  if (!npm) {
    logError('npm not found');
    return 1;
  }
  const defects = loadExpectedFixtureDefects();
  const startedAt = Date.now();

  logStep('Running npm run test:e2e against the fixture site');
  const run = runCommand(npm, ['run', 'test:e2e']);
  logStep(`npm run test:e2e exited with ${run.status ?? 'null'}; applying the expected-defects gate`);

  const reports = SUITES.map((suite) => {
    const file = playwrightSuiteResultsPath(suite);
    // A results file from an earlier run must not stand in for this one.
    const fresh = fs.existsSync(file) && fs.statSync(file).mtimeMs >= startedAt;
    return { suite, report: fresh ? loadPlaywrightJsonReport(file) : null };
  });
  const result = evaluateFixtureRun(reports, defects);
  console.log(formatFixtureGate(result));

  if (result.ok) {
    logSuccess('Only the fixture’s known defects failed, and each was detected in every browser.');
    return 0;
  }
  return 1;
}

process.exit(main());
