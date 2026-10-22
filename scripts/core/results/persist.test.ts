import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { buildCanonicalAttempt } from './identity';
import { buildCanonicalStore, readCanonicalStore, readCanonicalSummary, writeCanonicalStore } from './persist';
import { CANONICAL_RESULT_SCHEMA } from './types';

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
