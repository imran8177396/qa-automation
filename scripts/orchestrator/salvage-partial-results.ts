import fs from 'node:fs';
import { PARTIAL_RESULTS_MARKER } from './stage-timeouts';
import { playwrightSuitePartialResultsPath, playwrightSuiteResultsPath, type PlaywrightSuiteName } from '../lib/playwright-suites';

/** Stages whose Playwright suites write a partial results file while they run. */
const PARTIAL_RESULT_SUITES: Readonly<Record<string, readonly PlaywrightSuiteName[]>> = {
  e2e: ['e2e', 'generated-check'],
};

export interface SalvagedSuite {
  suite: string;
  tests: number;
}

function mtimeMs(file: string): number | null {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

/**
 * After a stage is killed on its time limit, promote the partial results file to results.json so what finished is not
 * lost. Only when the final file is missing or older than this stage, and the partial file was written during it.
 * The promoted file is marked `"partial": true`. Returns the test count, or null when nothing was promoted.
 */
export function promotePartialResults(input: {
  partialPath: string;
  resultsPath: string;
  startedAtMs: number;
}): number | null {
  const partialAt = mtimeMs(input.partialPath);
  if (partialAt == null || partialAt < input.startedAtMs) return null;
  const resultsAt = mtimeMs(input.resultsPath);
  if (resultsAt != null && resultsAt >= input.startedAtMs) return null;
  const report = JSON.parse(fs.readFileSync(input.partialPath, 'utf8')) as {
    stats?: { expected?: number; unexpected?: number; skipped?: number; flaky?: number };
  };
  const stats = report.stats ?? {};
  const tests = (stats.expected ?? 0) + (stats.unexpected ?? 0) + (stats.skipped ?? 0) + (stats.flaky ?? 0);
  if (tests === 0) return null;
  fs.writeFileSync(input.resultsPath, JSON.stringify({ ...report, partial: true }));
  return tests;
}

/** Promote partial results for a timed-out stage. Never throws: a salvage problem must not hide the timeout. */
export function salvageStagePartialResults(stageKey: string, startedAtMs: number): SalvagedSuite[] {
  const salvaged: SalvagedSuite[] = [];
  for (const suite of PARTIAL_RESULT_SUITES[stageKey] ?? []) {
    try {
      const tests = promotePartialResults({
        partialPath: playwrightSuitePartialResultsPath(suite),
        resultsPath: playwrightSuiteResultsPath(suite),
        startedAtMs,
      });
      if (tests != null) salvaged.push({ suite, tests });
    } catch {
      // Unreadable partial file: leave the timeout as recorded.
    }
  }
  return salvaged;
}

export function describeSalvage(salvaged: readonly SalvagedSuite[]): string {
  if (salvaged.length === 0) return '';
  const parts = salvaged.map((row) => `${row.tests} finished test(s) in ${row.suite}`).join(', ');
  return ` ${PARTIAL_RESULTS_MARKER} (${parts}); results.json is marked partial and the remaining tests did not run.`;
}
