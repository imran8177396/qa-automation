import fs from 'fs';
import path from 'path';
import { test, expect } from '../../../fixtures/qa-test';
import { readJsonIfExists, writeJson } from '../../../scripts/discovery/write-json';
import { shrinkToFailingPrefix } from '../../../scripts/exploration/shrink';
import type {
  ExplorationCatalog,
  ExplorationResultRow,
  ExplorationResults,
  ExplorationScenarioStatus,
} from '../../../scripts/exploration/types';
import { EXPLORATION_STATUSES } from '../../../scripts/exploration/types';
import { PATHS } from '../../../scripts/lib/paths';

/**
 * Executes evidence-backed exploratory scenarios produced by coverage planning.
 * Does not write specs outside tests/e2e/generated. Unexecuted rows stay "generated".
 */

test.describe.configure({ mode: 'serial' });

function emptyCounts(): Record<ExplorationScenarioStatus, number> {
  return {
    generated: 0,
    approved: 0,
    executed: 0,
    passed: 0,
    failed: 0,
    blocked: 0,
    'requires-review': 0,
  };
}

const catalog = readJsonIfExists<ExplorationCatalog>(PATHS.exploratoryScenariosFile);
const rows: ExplorationResultRow[] = [];
let startedAt = Date.now();

function remember(row: ExplorationResultRow): void {
  rows.push({ ...row, seed: row.seed ?? catalog?.seed ?? 0 });
}

test.beforeAll(() => {
  startedAt = Date.now();
});

test.afterAll(() => {
  const counts = emptyCounts();
  for (const row of rows) counts[row.status] += 1;
  const results: ExplorationResults = {
    generatedAt: new Date().toISOString(),
    seed: catalog?.seed ?? 0,
    officialCoverageExcluded: true,
    counts,
    rows,
  };
  fs.mkdirSync(path.dirname(PATHS.exploratoryResultsFile), { recursive: true });
  writeJson(PATHS.exploratoryResultsFile, results);
});

test('@exploratory records catalog outcomes without treating unexecuted rows as coverage', { tag: ['@exploratory'] }, async () => {
  if (!catalog || !catalog.enabled) {
    remember({
      id: 'EXPLORATION-DISABLED',
      seed: 0,
      status: 'blocked',
      reason: catalog?.note ?? 'Exploratory catalog was not written. Run coverage planning.',
    });
    expect(PATHS.exploratoryScenariosFile).toContain('exploratory-scenarios.json');
    return;
  }

  for (const scenario of catalog.scenarios) {
    if (scenario.status === 'generated' && scenario.expectedOutcome.kind === 'evidence') continue;
    remember({
      id: scenario.id,
      seed: scenario.seed,
      status: scenario.expectedOutcome.kind === 'exploratory' ? 'requires-review' : scenario.status,
      reason:
        scenario.expectedOutcome.kind === 'exploratory'
          ? 'Unknown expected behavior. Recorded for review. Not a confirmed defect.'
          : scenario.statusReason,
      actions: scenario.actions,
    });
  }

  expect(catalog.officialCoverage).toBe(false);
  expect(EXPLORATION_STATUSES).toContain('generated');
});

const executable = (catalog?.scenarios ?? []).filter(
  (scenario) =>
    scenario.status === 'generated' &&
    scenario.expectedOutcome.kind === 'evidence' &&
    scenario.safetyLevel === 'safe' &&
    scenario.actions.length > 0
);

for (const scenario of executable) {
  test(`@exploratory ${scenario.id} ${scenario.sourceFeature}`, { tag: ['@exploratory'] }, async ({ discoveredPage }) => {
    const budget = catalog?.limits.maxDurationMs ?? 180000;
    if (Date.now() - startedAt > budget) {
      remember({
        id: scenario.id,
        seed: scenario.seed,
        status: 'generated',
        reason: 'Exploration time budget exhausted. Scenario was not executed and is not coverage.',
        actions: scenario.actions,
      });
      return;
    }

    let stepIndex = 0;
    try {
      for (const step of scenario.actions) {
        stepIndex = step.index;
        if (!step.locator) throw new Error(`${scenario.id} missing locator`);
        await discoveredPage.open(step.url);
        if (step.kind === 'fill-no-submit') {
          await discoveredPage.fillWithoutSubmit(step.locator, step.fillValue ?? '');
          await discoveredPage.expectConstraintValidity(step.locator, false);
        } else if (step.kind === 'click-link') {
          if (!step.href) throw new Error(`${scenario.id} missing observed href`);
          await discoveredPage.clickLink(step.locator, step.href, step.url);
        } else {
          await discoveredPage.expectVisible(step.locator);
        }
      }
      remember({
        id: scenario.id,
        seed: scenario.seed,
        status: 'passed',
        reason: scenario.expectedOutcome.statement,
        actions: scenario.actions,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const minimized = shrinkToFailingPrefix(scenario.actions, stepIndex);
      const failurePath = path.join(PATHS.reports.discovery, 'exploration-failures', `${scenario.id}.json`);
      fs.mkdirSync(path.dirname(failurePath), { recursive: true });
      writeJson(failurePath, {
        id: scenario.id,
        seed: scenario.seed,
        status: 'failed',
        reason: message,
        actions: scenario.actions,
        minimizedActions: minimized,
      });
      remember({
        id: scenario.id,
        seed: scenario.seed,
        status: 'failed',
        reason: `Evidence assertion failed (observed contract, not an unknown expectation): ${message}`,
        actions: scenario.actions,
        failedStepIndex: stepIndex,
        minimizedActions: minimized,
      });
      throw error;
    }
  });
}
