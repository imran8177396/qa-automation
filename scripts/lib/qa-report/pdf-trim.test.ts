import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findingsOmissionNote, imagesOmissionNote, listOmissionNote, planFindingsForPdf } from './pdf-trim';

test('evidence lists are noted only when they exceed the cap', () => {
  assert.equal(listOmissionNote(40, 40), null);
  assert.match(listOmissionNote(1112, 40) ?? '', /Showing 40 of 1112 evidence entries.*HTML and JSON/);
});

test('non-actionable findings are always omitted and only counted', () => {
  const plan = planFindingsForPdf(['BLOCKED', 'FAILED_PRODUCT', 'NOT_APPLICABLE', 'NOT_EXECUTED', 'BLOCKED']);
  assert.deepEqual(plan.keep, [false, true, false, false, false]);
  assert.deepEqual(plan.omitted, [
    { status: 'BLOCKED', count: 2 },
    { status: 'NOT_APPLICABLE', count: 1 },
    { status: 'NOT_EXECUTED', count: 1 },
  ]);
  assert.equal(plan.omittedTotal, 4);
});

test('when over the cap, product failures are kept before automation errors and reviews, in document order', () => {
  const statuses = ['NEEDS_REVIEW', 'FAILED_PRODUCT', 'ERROR_AUTOMATION', 'FAILED_PRODUCT', 'NEEDS_REVIEW'];
  const plan = planFindingsForPdf(statuses, 3);
  assert.deepEqual(plan.keep, [false, true, true, true, false]);
  assert.deepEqual(plan.omitted, [{ status: 'NEEDS_REVIEW', count: 2 }]);
});

test('nothing is dropped when the actionable findings fit under the cap', () => {
  const plan = planFindingsForPdf(['FAILED_PRODUCT', 'NEEDS_REVIEW', 'SOMETHING_NEW'], 150);
  assert.deepEqual(plan.keep, [true, true, true]);
  assert.equal(plan.omittedTotal, 0);
});

test('omission notes state real counts, and no image note is written when everything fits', () => {
  const plan = planFindingsForPdf(['BLOCKED', 'FAILED_PRODUCT']);
  assert.match(findingsOmissionNote(plan, 2), /Showing 1 of 2 findings.*1 BLOCKED omitted.*HTML and JSON/);
  assert.equal(imagesOmissionNote(60, 60), null);
  assert.match(imagesOmissionNote(4131, 60) ?? '', /Showing 60 of 4131 screenshots/);
});
