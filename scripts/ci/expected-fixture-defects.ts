/**
 * PR CI gate for the local fixture site, which contains some defects on purpose.
 *
 * Two-way check against fixtures/site/expected-defects.json:
 * - every test whose final attempt failed must match an expected defect (else: unexpected failure);
 * - every expected defect must be detected by at least one failing test in every browser project
 *   that ran (else: the engine stopped detecting it).
 * A missing or stale results file is a failure, never a pass. Only for QA_TARGET_PROFILE=fixture.
 */
import fs from 'fs';
import path from 'path';
import { PATHS } from '../lib/paths';
import {
  combinedErrorMessage,
  walkPlaywrightSpecs,
  type PlaywrightJsonReport,
  type PlaywrightJsonResult,
} from '../lib/playwright-results';

export const EXPECTED_FIXTURE_DEFECTS_FILE = path.join(PATHS.root, 'fixtures', 'site', 'expected-defects.json');

export interface ExpectedFixtureDefect {
  id: string;
  description: string;
  /** file:line in the fixture that proves the defect is intentional. */
  evidence: string;
  /** Spec file basename the defect is reported from. */
  specFile: string;
  /** Regular expression matched against the failing attempt's error message. */
  errorPattern: string;
}

export interface FixtureSuiteReport {
  suite: string;
  /** null when the results file is missing or older than this run. */
  report: PlaywrightJsonReport | null;
}

export interface FixtureTestFailure {
  suite: string;
  specFile: string;
  title: string;
  project: string;
  error: string;
}

export interface FixtureGateResult {
  ok: boolean;
  missingSuites: string[];
  expectedFailures: Array<FixtureTestFailure & { defectId: string }>;
  unexpectedFailures: FixtureTestFailure[];
  /** Expected defects not detected, per browser project. */
  undetected: Array<{ defectId: string; project: string }>;
  projects: string[];
}

export function loadExpectedFixtureDefects(file = EXPECTED_FIXTURE_DEFECTS_FILE): ExpectedFixtureDefect[] {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { defects?: ExpectedFixtureDefect[] };
  const defects = parsed.defects ?? [];
  for (const defect of defects) {
    if (!defect.id || !defect.specFile || !defect.errorPattern || !defect.evidence) {
      throw new Error(`Invalid expected fixture defect entry: ${JSON.stringify(defect)}`);
    }
    new RegExp(defect.errorPattern); // throws on an invalid pattern
  }
  return defects;
}

const FAILED = new Set(['failed', 'timedout', 'interrupted', 'unexpected']);

function finalResult(results: PlaywrightJsonResult[] | undefined): PlaywrightJsonResult | undefined {
  return results && results.length > 0 ? results[results.length - 1] : undefined;
}

function matchDefect(failure: FixtureTestFailure, defects: ExpectedFixtureDefect[]): ExpectedFixtureDefect | undefined {
  return defects.find(
    (defect) => failure.specFile === defect.specFile && new RegExp(defect.errorPattern).test(failure.error)
  );
}

export function evaluateFixtureRun(reports: FixtureSuiteReport[], defects: ExpectedFixtureDefect[]): FixtureGateResult {
  const missingSuites = reports.filter((row) => !row.report).map((row) => row.suite);
  const expectedFailures: FixtureGateResult['expectedFailures'] = [];
  const unexpectedFailures: FixtureTestFailure[] = [];
  const projects = new Set<string>();

  for (const { suite, report } of reports) {
    if (!report) continue;
    for (const spec of walkPlaywrightSpecs(report.suites)) {
      for (const test of spec.tests ?? []) {
        const project = test.projectName ?? test.projectId ?? 'unknown';
        const last = finalResult(test.results);
        if (!last) continue;
        projects.add(project);
        if (!FAILED.has((last.status ?? '').toLowerCase())) continue;
        const failure: FixtureTestFailure = {
          suite,
          specFile: path.basename(spec.file ?? ''),
          title: spec.title ?? '',
          project,
          error: combinedErrorMessage(last),
        };
        const defect = matchDefect(failure, defects);
        if (defect) expectedFailures.push({ ...failure, defectId: defect.id });
        else unexpectedFailures.push(failure);
      }
    }
  }

  const projectList = [...projects].sort();
  const undetected: FixtureGateResult['undetected'] = [];
  for (const defect of defects) {
    for (const project of projectList) {
      if (!expectedFailures.some((row) => row.defectId === defect.id && row.project === project)) {
        undetected.push({ defectId: defect.id, project });
      }
    }
  }

  const ok =
    missingSuites.length === 0 && projectList.length > 0 && unexpectedFailures.length === 0 && undetected.length === 0;
  return { ok, missingSuites, expectedFailures, unexpectedFailures, undetected, projects: projectList };
}

export function formatFixtureGate(result: FixtureGateResult): string {
  const lines = [
    `Fixture CI gate: ${result.ok ? 'PASS' : 'FAIL'}`,
    `Browser projects: ${result.projects.join(', ') || 'none'}`,
    `Expected fixture defects detected: ${result.expectedFailures.length} failing test(s)`,
  ];
  if (result.projects.length === 0) lines.push('No test results were found — E2E did not run.');
  for (const suite of result.missingSuites) lines.push(`MISSING results for suite ${suite} (not written by this run).`);
  for (const row of result.unexpectedFailures) {
    lines.push(`UNEXPECTED failure [${row.project}] ${row.specFile} › ${row.title}\n    ${row.error.split('\n')[0]}`);
  }
  for (const row of result.undetected) {
    lines.push(`NOT DETECTED [${row.project}] expected fixture defect ${row.defectId} — the engine no longer reports it.`);
  }
  return lines.join('\n');
}
