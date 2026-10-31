import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildProductDefectGroups, isProductDefect, summarizeProductDefects } from './product-defects';
import type { ClassifiedFailure } from './types';

function row(partial: Partial<ClassifiedFailure> & { project?: string; spec?: string }): ClassifiedFailure {
  return {
    id: 'x',
    testId: `${partial.spec ?? 'social-links.spec.ts'}::t::${partial.project ?? 'chromium'}`,
    source: 'e2e',
    title: 't',
    classification: 'ASSERTION_FAILURE',
    ruleFired: 'ERROR_TEXT_ASSERTION',
    evidenceExcerpt: '',
    confidence: 'medium',
    rationale: '',
    evidence: { specFile: partial.spec ?? 'social-links.spec.ts', projectName: partial.project ?? 'chromium' },
    ...partial,
  } as unknown as ClassifiedFailure;
}

const noopener = (page: string, project: string) =>
  row({
    project,
    title: `${page} social icon links`,
    evidenceExcerpt: `Error: ${page} [non-footer #0] href="https://wa.me/1": rel must include noopener (got rel="") expect(received).toBe(expected)`,
  });

describe('product defects', () => {
  it('only assertion failures outside baselines and engine self-tests count', () => {
    assert.equal(isProductDefect(row({})), true);
    assert.equal(isProductDefect(row({ classification: 'BASELINE_MISSING' })), false);
    assert.equal(isProductDefect(row({ classification: 'NAVIGATION_TIMEOUT' })), false);
    assert.equal(isProductDefect(row({ spec: 'tests/engine-health/self.spec.ts' })), false);
  });

  it('the same error across pages and browsers is one defect with all URLs and browsers', () => {
    const groups = buildProductDefectGroups([
      noopener('/', 'chromium'),
      noopener('/', 'firefox'),
      noopener('/contactUs/', 'webkit'),
    ]);
    assert.equal(groups.length, 1);
    assert.deepEqual(groups[0]?.urls, ['/', '/contactUs/']);
    assert.deepEqual(groups[0]?.browsers, ['chromium', 'firefox', 'webkit']);
    assert.equal(groups[0]?.category, 'security');
    assert.equal(groups[0]?.severity, 'High');
  });

  it('ranks by severity then affected URLs and keeps at most five', () => {
    const rows: ClassifiedFailure[] = [];
    for (let i = 0; i < 7; i += 1) {
      rows.push(
        row({
          spec: 'content.spec.ts',
          source: 'e2e',
          title: `item ${i}`,
          evidenceExcerpt: `Error: / widget ${i} is missing`,
        })
      );
    }
    rows.push(noopener('/', 'chromium'));
    const summary = summarizeProductDefects(rows);
    assert.equal(summary.groupCount, 8);
    assert.equal(summary.top.length, 5);
    assert.equal(summary.top[0]?.severity, 'High');
  });

  it('no defects yields an empty summary', () => {
    assert.deepEqual(summarizeProductDefects([row({ classification: 'FLAKY' })]), { groupCount: 0, top: [] });
  });
});

import { summarizeUrls } from '../lib/qa-report/top-product-defects';

describe('top defects URL display', () => {
  it('shows three URLs then a count', () => {
    assert.equal(summarizeUrls(['/a', '/b']), '/a, /b');
    assert.equal(summarizeUrls(['/a', '/b', '/c', '/d', '/e']), '/a, /b, /c (+2 more)');
    assert.equal(summarizeUrls([]), 'n/a');
  });
});
