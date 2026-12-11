import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { buildCanonicalAttempt } from './identity';
import {
  buildCanonicalStore,
  canonicalUnavailableReason,
  readCanonicalStore,
  readCanonicalSummary,
  writeCanonicalStore,
} from './persist';
import { CANONICAL_RESULT_SCHEMA, type CanonicalRunSummary } from './types';

describe('canonical JSON persistence', () => {
  it('round-trips a store and derives summary from outcomes', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-canonical-'));
    const resultsPath = path.join(dir, 'canonical-results.json');
    const summaryPath = path.join(dir, 'canonical-summary.json');
    const store = buildCanonicalStore({
      runId: 'run-persist',
      projectId: 'default',
      environmentId: 'development',
      targetUrl: 'https://example.test/',
      attempts: [
        buildCanonicalAttempt({
          runId: 'run-persist',
          testCaseId: 'TC-persist',
          module: 'ui',
          testCategory: 'e2e',
          sourceStatus: 'PASS',
          targetUrl: 'https://example.test/',
        }),
      ],
    });
    const written = writeCanonicalStore(store, { results: resultsPath, summary: summaryPath });
    const loaded = readCanonicalStore(resultsPath);
    const summary = readCanonicalSummary(summaryPath);
    assert.equal(loaded?.schema, CANONICAL_RESULT_SCHEMA);
    assert.equal(loaded?.attempts.length, 1);
    assert.equal(loaded?.outcomes[0]?.finalStatus, 'PASSED');
    assert.equal(summary?.passedCount, 0);
    assert.equal(summary?.needsReviewCount, 1);
    assert.equal(summary?.productPassRatePercent, null);
    assert.match(summary?.metrics?.productPassRate.display ?? '', /NOT_MEASURED/);
    assert.equal(written.summary.passedCount, summary?.passedCount);
  });

  it('rejects files that are not canonical-results/v1', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-canonical-bad-'));
    const file = path.join(dir, 'canonical-summary.json');
    fs.writeFileSync(file, JSON.stringify({ schema: 'other', byStatus: {} }), 'utf8');
    assert.equal(readCanonicalSummary(file), null);
  });
});

describe('canonicalUnavailableReason', () => {
  const summaryAt = (generatedAt: Date, runId = 'RUN-1') =>
    ({ schema: CANONICAL_RESULT_SCHEMA, generatedAt: generatedAt.toISOString(), runId, byStatus: {} }) as unknown as CanonicalRunSummary;

  function withReportsRoot(run: (reportsRoot: string, write: (relative: string, body: unknown) => void) => void): void {
    const reportsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-canonical-current-'));
    const write = (relative: string, body: unknown) => {
      const file = path.join(reportsRoot, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(body), 'utf8');
    };
    try {
      run(reportsRoot, write);
    } finally {
      fs.rmSync(reportsRoot, { recursive: true, force: true });
    }
  }

  it('accepts a summary for the current run built after the Playwright results', () => {
    withReportsRoot((reportsRoot, write) => {
      write('playwright/responsive/results.json', { suites: [] });
      const later = new Date(Date.now() + 60_000);
      assert.equal(canonicalUnavailableReason(summaryAt(later), { reportsRoot, executionId: 'RUN-1' }), null);
    });
  });

  it('rejects a summary that belongs to another run', () => {
    withReportsRoot((reportsRoot) => {
      const reason = canonicalUnavailableReason(summaryAt(new Date(), 'RUN-OLD'), { reportsRoot, executionId: 'RUN-1' });
      assert.match(reason ?? '', /belongs to run RUN-OLD, not the current run RUN-1/);
    });
  });

  it('rejects a summary older than a Playwright results file of the same run', () => {
    withReportsRoot((reportsRoot, write) => {
      write('playwright/responsive/results.json', { suites: [] });
      const earlier = new Date(Date.now() - 60 * 60_000);
      const reason = canonicalUnavailableReason(summaryAt(earlier), { reportsRoot, executionId: 'RUN-1' });
      assert.match(reason ?? '', /is older than playwright[\\/]responsive[\\/]results\.json/);
    });
  });

  it('reports a missing summary', () => {
    withReportsRoot((reportsRoot) => {
      assert.equal(canonicalUnavailableReason(null, { reportsRoot, executionId: 'RUN-1' }), 'canonical-summary.json is missing');
    });
  });

  it('uses the orchestrator UNAVAILABLE record for the current run only', () => {
    withReportsRoot((reportsRoot, write) => {
      const later = new Date(Date.now() + 60_000);
      write('orchestrator/summary.json', {
        executionId: 'RUN-1',
        canonical: { status: 'UNAVAILABLE', reason: 'Canonical rebuild failed: disk full' },
      });
      assert.equal(
        canonicalUnavailableReason(summaryAt(later), { reportsRoot, executionId: 'RUN-1' }),
        'Canonical rebuild failed: disk full'
      );
      assert.equal(canonicalUnavailableReason(summaryAt(later, 'RUN-2'), { reportsRoot, executionId: 'RUN-2' }), null);
    });
  });

  it('uses the failure-analysis UNAVAILABLE record when the rebuild after analyze:failures failed', () => {
    withReportsRoot((reportsRoot, write) => {
      const analyzedAt = new Date();
      write('failures/summary.json', {
        generatedAt: analyzedAt.toISOString(),
        canonical: { status: 'UNAVAILABLE', reason: 'Canonical rebuild failed: bad JSON' },
      });
      const stale = summaryAt(new Date(analyzedAt.getTime() - 60_000));
      assert.equal(canonicalUnavailableReason(stale, { reportsRoot, executionId: 'RUN-1' }), 'Canonical rebuild failed: bad JSON');
      assert.equal(canonicalUnavailableReason(null, { reportsRoot, executionId: 'RUN-1' }), 'Canonical rebuild failed: bad JSON');
    });
  });

  it('ignores a failure-analysis UNAVAILABLE record once a newer canonical summary exists', () => {
    withReportsRoot((reportsRoot, write) => {
      const analyzedAt = new Date(Date.now() - 60_000);
      write('failures/summary.json', {
        generatedAt: analyzedAt.toISOString(),
        canonical: { status: 'UNAVAILABLE', reason: 'Canonical rebuild failed: bad JSON' },
      });
      assert.equal(canonicalUnavailableReason(summaryAt(new Date()), { reportsRoot, executionId: 'RUN-1' }), null);
    });
  });
});
