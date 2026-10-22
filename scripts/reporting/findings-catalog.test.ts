import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CanonicalAttempt, CanonicalResultStore } from '../core/results/types';
import { CANONICAL_RESULT_SCHEMA } from '../core/results/types';
import { buildExecutiveReport, renderExecutiveReportHtml } from './executive-report';
import { buildFindingsCatalog } from './findings-catalog';
import { renderFindingsSection } from './findings-html';
import { validateReportIntegrity } from './report-integrity';

function attempt(partial: Partial<CanonicalAttempt> & Pick<CanonicalAttempt, 'attemptId' | 'testCaseId' | 'canonicalStatus'>): CanonicalAttempt {
  return {
    schema: CANONICAL_RESULT_SCHEMA,
    projectId: 'schiwo',
    environmentId: 'production',
    runId: 'run-1',
    attemptNumber: 0,
    module: 'e2e',
    testCategory: 'ui',
    sourceTitle: 'home loads',
    targetUrl: 'https://www.schiwopakistan.com/',
    browser: 'chromium',
    viewport: '1280x720',
    startedAt: '2026-10-17T00:00:00.000Z',
    endedAt: '2026-10-17T00:00:01.000Z',
    durationMs: 1000,
    sourceStatus: 'FAIL',
    mappingReason: 'test',
    failureCategory: 'PRODUCT',
    severity: 'high',
    errorMessage: null,
    stackTrace: null,
    evidence: [],
    assertionRan: true,
    evidencePresent: false,
    isRetest: false,
    isRetry: false,
    ...partial,
  };
}

function store(attempts: CanonicalAttempt[]): CanonicalResultStore {
  return {
    schema: CANONICAL_RESULT_SCHEMA,
    generatedAt: '2026-10-17T00:00:00.000Z',
    projectId: 'schiwo',
    environmentId: 'production',
    runId: 'run-1',
    targetUrl: 'https://www.schiwopakistan.com/',
    attempts,
    outcomes: [],
  };
}

describe('findings catalog', () => {
  it('does not mark a missing screenshot as captured', () => {
    const catalog = buildFindingsCatalog(
      store([
        attempt({
          attemptId: 'a1',
          testCaseId: 'TC-1',
          canonicalStatus: 'FAILED_PRODUCT',
          evidence: [{ kind: 'screenshot', path: 'missing.png', available: true }],
        }),
      ]),
      { fileExists: () => false }
    );
    assert.equal(catalog.findings[0]?.evidence[0]?.availability, 'incomplete');
    assert.notEqual(catalog.findings[0]?.evidence[0]?.availability, 'captured');
  });

  it('keeps assertion failures distinct from unique failed test cases', () => {
    const catalog = buildFindingsCatalog(
      store([
        attempt({
          attemptId: 'a1',
          testCaseId: 'TC-1',
          canonicalStatus: 'FAILED_PRODUCT',
          errorMessage: 'Expected: one\nExpected: two',
        }),
        attempt({
          attemptId: 'a2',
          testCaseId: 'TC-1',
          canonicalStatus: 'FAILED_PRODUCT',
          attemptNumber: 1,
          isRetry: true,
          errorMessage: 'Expected: three',
        }),
      ]),
      { fileExists: () => false }
    );
    assert.equal(catalog.summary.uniqueFailedTestCases, 1);
    assert.equal(catalog.summary.assertionFailureCount, 3);
    assert.equal(catalog.summary.findingCount, 2);
    assert.equal(validateReportIntegrity({ catalog }).ok, true);
  });

  it('fails integrity when a summary count disagrees with the records', () => {
    const catalog = buildFindingsCatalog(
      store([attempt({ attemptId: 'a1', testCaseId: 'TC-1', canonicalStatus: 'BLOCKED' })]),
      { fileExists: () => false }
    );
    const broken = { ...catalog, summary: { ...catalog.summary, findingCount: 9 } };
    const result = validateReportIntegrity({ catalog: broken });
    assert.equal(result.ok, false);
    assert.match(result.failures.join(' '), /finding count/i);
  });

  it('renders filters and links a release finding from the executive report', () => {
    const catalog = buildFindingsCatalog(
      store([
        attempt({
          attemptId: 'blocker',
          testCaseId: 'TC-9',
          canonicalStatus: 'FAILED_PRODUCT',
          severity: 'critical',
          errorMessage: 'Expected: safe\nReceived: open',
        }),
      ]),
      { fileExists: () => false }
    );
    const html = renderFindingsSection(catalog);
    assert.match(html, /finding-search/);
    assert.match(html, /data-browser="chromium"/);
    assert.match(html, /id="FND-blocker"/);
    const executive = buildExecutiveReport({ catalog, metrics: null, missingModules: ['accessibility'] });
    const executiveHtml = renderExecutiveReportHtml(executive);
    assert.match(executiveHtml, /MASTER-QA-REPORT\.html#FND-blocker/);
    assert.match(executiveHtml, /accessibility/);
    assert.deepEqual(executive.findingIds, ['FND-blocker']);
  });

  it('does not invent findings when canonical results are absent', () => {
    const catalog = buildFindingsCatalog(null);
    assert.equal(catalog.findings.length, 0);
    assert.equal(catalog.source, 'not_present');
    assert.match(catalog.reason, /not invented/);
    assert.equal(validateReportIntegrity({ catalog }).ok, true);
  });
});
