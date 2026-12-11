import fs from 'node:fs';
import path from 'node:path';
import {
  combinedErrorMessage,
  combinedErrorStack,
  loadPlaywrightJsonReport,
  parseAssertionExpectedActual,
  walkPlaywrightSpecs,
  type PlaywrightJsonResult,
} from '../../lib/playwright-results';
import { PLAYWRIGHT_SUITE_NAMES, PLAYWRIGHT_SUITE_OUTPUT_PATHS, type PlaywrightSuiteName } from '../../lib/playwright-suites';
import { NOT_AVAILABLE } from '../../lib/suite-origin';
import type { CanonicalAttempt, CanonicalEvidenceRef } from './types';
import { assertionRanFromError, buildCanonicalAttempt, canonicalTestCaseId } from './identity';
import { executionBelongsToProject } from '../target-policy/policy';
import type { TargetPolicy } from '../target-policy/types';
import { isDnsFailureText } from '../../failures/network-text';

export interface PlaywrightEvidenceOptions {
  /**
   * Run-specific evidence folder. When set, a passed result references a copy of its
   * results JSON at <evidenceDir>/playwright/<suite>/results.json.
   */
  evidenceDir?: string | null;
}

function attemptEvidence(result: PlaywrightJsonResult): CanonicalEvidenceRef[] {
  const refs: CanonicalEvidenceRef[] = [];
  for (const attachment of result.attachments ?? []) {
    if (!attachment.path) continue;
    refs.push({
      kind: attachment.contentType?.startsWith('image/') ? 'screenshot' : attachment.name ?? 'attachment',
      path: attachment.path,
      available: true,
    });
  }
  return refs;
}

/** Copies the results JSON into the run's evidence folder so the reference survives the next run. */
function snapshotResults(resultsPath: string, destination: string): CanonicalEvidenceRef | null {
  try {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(resultsPath, destination);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`Playwright results snapshot failed (${destination}): ${message}. Passed results keep no evidence reference.`);
    return null;
  }
  return { kind: 'playwright-results', path: destination, available: fs.existsSync(destination) };
}

function endedAt(result: PlaywrightJsonResult): string | null {
  if (!result.startTime || typeof result.duration !== 'number') return result.startTime ?? null;
  const start = Date.parse(result.startTime);
  if (Number.isNaN(start)) return result.startTime;
  return new Date(start + result.duration).toISOString();
}

export function canonicalAttemptsFromPlaywrightReport(
  suiteName: PlaywrightSuiteName,
  defaults: { projectId?: string; environmentId?: string; runId?: string; targetUrl?: string } = {},
  policy?: TargetPolicy | null,
  options: PlaywrightEvidenceOptions & { resultsPath?: string } = {}
): CanonicalAttempt[] {
  const resultsPath = options.resultsPath ?? PLAYWRIGHT_SUITE_OUTPUT_PATHS[suiteName];
  const report = loadPlaywrightJsonReport(resultsPath);
  if (!report) return [];
  let passedEvidence: CanonicalEvidenceRef | null | undefined;
  const evidenceFor = (result: PlaywrightJsonResult): CanonicalEvidenceRef[] => {
    const refs = attemptEvidence(result);
    if (result.status !== 'passed' || !options.evidenceDir) return refs;
    if (passedEvidence === undefined) {
      passedEvidence = snapshotResults(
        resultsPath,
        path.join(options.evidenceDir, 'playwright', suiteName, 'results.json')
      );
    }
    return passedEvidence ? [...refs, passedEvidence] : refs;
  };
  const attempts: CanonicalAttempt[] = [];
  for (const spec of walkPlaywrightSpecs(report.suites)) {
    const specFile = path.basename(spec.file ?? '');
    const title = spec.title ?? '';
    for (const test of spec.tests ?? []) {
      const browser = test.projectName ?? test.projectId ?? null;
      if (
        policy &&
        !executionBelongsToProject(
          {
            projectId: defaults.projectId,
            environmentId: defaults.environmentId,
            runId: defaults.runId,
            specFile,
            title,
            targetUrl: defaults.targetUrl,
          },
          policy
        ).include
      ) {
        continue;
      }
      const testCaseId = canonicalTestCaseId({
        module: suiteName,
        name: title,
        sourceId: `${specFile}:${title}`,
        browser,
      });
      const results = test.results ?? [];
      if (results.length === 0) {
        attempts.push(
          buildCanonicalAttempt(
            {
              ...defaults,
              testCaseId,
              attemptNumber: 0,
              module: suiteName,
              testCategory: 'ui',
              sourceTitle: title,
              browser,
              sourceStatus: spec.ok ? 'PASS' : 'NOT_EXECUTED',
              assertionRan: spec.ok === true,
              evidence: [],
            },
            defaults
          )
        );
        continue;
      }
      for (const result of results) {
        const errorMessage = combinedErrorMessage(result);
        const pair = parseAssertionExpectedActual(errorMessage);
        const hasAssertionPair = pair.expected !== NOT_AVAILABLE && pair.actual !== NOT_AVAILABLE;
        const attemptNumber = typeof result.retry === 'number' ? result.retry : 0;
        attempts.push(
          buildCanonicalAttempt(
            {
              ...defaults,
              testCaseId,
              attemptNumber,
              module: suiteName,
              testCategory: 'ui',
              sourceTitle: title,
              browser,
              startedAt: result.startTime ?? null,
              endedAt: endedAt(result),
              durationMs: typeof result.duration === 'number' ? result.duration : null,
              sourceStatus: result.status ?? (spec.ok ? 'PASS' : 'FAIL'),
              errorMessage: errorMessage || null,
              stackTrace: combinedErrorStack(result) || null,
              evidence: evidenceFor(result),
              failureClass: isDnsFailureText(errorMessage) ? 'NETWORK_ERROR' : null,
              assertionRan: assertionRanFromError({
                sourceStatus: result.status ?? '',
                errorMessage,
                hasAssertionPair,
              }),
            },
            defaults
          )
        );
      }
    }
  }
  return attempts;
}

export function canonicalAttemptsFromAllPlaywrightSuites(
  defaults: { projectId?: string; environmentId?: string; runId?: string; targetUrl?: string } = {},
  policy?: TargetPolicy | null,
  options: PlaywrightEvidenceOptions = {}
): CanonicalAttempt[] {
  return PLAYWRIGHT_SUITE_NAMES.flatMap((suite) =>
    canonicalAttemptsFromPlaywrightReport(suite, defaults, policy, options)
  );
}
