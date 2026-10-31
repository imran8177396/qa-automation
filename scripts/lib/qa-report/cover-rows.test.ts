import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NOT_AVAILABLE } from '../suite-origin';
import { coverAttributeRows, resolveRevisionHistory } from './cover-rows';

const meta = {
  applicationName: 'App',
  executionId: 'E1',
  testingPhase: 'Full',
  environment: 'Public website — https://example.com',
  reportVersion: '1.1',
  executionDate: '2026-01-01T00:00:00+05:00',
  timezone: 'Asia/Karachi',
  preparedBy: 'A (QA)',
  reviewedBy: 'Pending reviewer sign-off',
  approvalDate: '',
  distribution: '',
  confidentiality: '',
  overallStatus: 'FAIL',
};

test('empty approval date, distribution and confidentiality rows are omitted, not NOT_AVAILABLE', () => {
  const labels = coverAttributeRows(meta).map((row) => row[0]);
  assert.equal(labels.includes('Approval date'), false);
  assert.equal(labels.includes('Distribution'), false);
  assert.equal(labels.includes('Confidentiality'), false);
  assert.equal(JSON.stringify(coverAttributeRows(meta)).includes(NOT_AVAILABLE), false);
});

test('configured values are rendered', () => {
  const rows = coverAttributeRows({ ...meta, approvalDate: '2026-02-01', distribution: 'QA team', confidentiality: 'Internal' });
  assert.deepEqual(
    rows.filter((row) => ['Approval date', 'Distribution', 'Confidentiality'].includes(row[0]!)).map((row) => row[1]),
    ['2026-02-01', 'QA team', 'Internal']
  );
});

test('version history fills only NOT_AVAILABLE date/author from git, and never invents when git is silent', () => {
  const rows = [
    { version: '1.1', date: NOT_AVAILABLE, author: NOT_AVAILABLE, summary: 's' },
    { version: '1.0', date: '2025-01-01', author: 'Kept', summary: 's' },
  ];
  const filled = resolveRevisionHistory(rows, { date: '2026-10-31T10:00:00+05:00', author: 'Muhammad Imran' });
  assert.equal(filled[0]?.date, '2026-10-31T10:00:00+05:00');
  assert.equal(filled[0]?.author, 'Muhammad Imran');
  assert.equal(filled[1]?.date, '2025-01-01');
  assert.equal(filled[1]?.author, 'Kept');
  const silent = resolveRevisionHistory(rows, { date: null, author: null });
  assert.equal(silent[0]?.date, '—');
  assert.equal(silent[0]?.author, '—');
});
