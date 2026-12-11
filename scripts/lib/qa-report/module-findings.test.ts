import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findingCountGap, recordedFindings } from './module-findings';
import { classifyVisualBaseline } from '../../visual/baseline-outcome';

describe('module findings', () => {
  it('uses findings.json when the summary does not embed the rows', () => {
    const rows = recordedFindings([], { findings: [{ id: 'R-1', status: 'FAIL' }] });
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.id, 'R-1');
  });

  it('keeps summary rows when they were embedded', () => {
    const rows = recordedFindings([{ id: 'inline' }], { findings: [{ id: 'file' }] });
    assert.equal(rows[0]?.id, 'inline');
  });

  it('reports a count gap without changing either number', () => {
    assert.equal(findingCountGap(94, 0), 'Summary failure count is 94; the findings file has 0 FAIL row(s). Counts were not rewritten.');
    assert.equal(findingCountGap(2, 2), null);
  });
});

describe('visual baseline outcome', () => {
  it('does not treat a missing baseline as a release failure unless policy requires it', () => {
    const missing = classifyVisualBaseline({
      compared: true,
      baselinePresent: false,
      matched: false,
      requireMissingBaseline: false,
    });
    assert.equal(missing.outcome, 'BASELINE_MISSING');
    assert.equal(missing.releaseFailure, false);
    const required = classifyVisualBaseline({
      compared: true,
      baselinePresent: false,
      matched: false,
      requireMissingBaseline: true,
    });
    assert.equal(required.releaseFailure, true);
  });

  it('records NEEDS_REVIEW when comparison evidence is missing and FAIL when a baseline mismatches', () => {
    assert.equal(
      classifyVisualBaseline({ compared: false, baselinePresent: false, matched: null, requireMissingBaseline: true }).outcome,
      'NEEDS_REVIEW'
    );
    const mismatch = classifyVisualBaseline({
      compared: true,
      baselinePresent: true,
      matched: false,
      requireMissingBaseline: false,
    });
    assert.equal(mismatch.outcome, 'FAIL');
    assert.equal(mismatch.releaseFailure, true);
  });
});
