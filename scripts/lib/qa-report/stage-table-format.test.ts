import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatStageDuration, stageTableHeading } from './stage-table-format';

test('long stage durations read as minutes and seconds, then hours and minutes', () => {
  assert.equal(formatStageDuration(850), '850ms');
  assert.equal(formatStageDuration(12_400), '12.4s');
  assert.equal(formatStageDuration(3_408_000), '56m 48s');
  assert.equal(formatStageDuration(60_000), '1m 00s');
  assert.equal(formatStageDuration(3_900_000), '1h 05m');
  assert.equal(formatStageDuration(60_000_000), '16h 40m');
});

test('rounding never produces 60 seconds', () => {
  assert.equal(formatStageDuration(119_600), '2m 00s');
});

test('a missing or invalid duration is NOT_AVAILABLE, never zero', () => {
  assert.equal(formatStageDuration(undefined), 'NOT_AVAILABLE');
  assert.equal(formatStageDuration(Number.NaN), 'NOT_AVAILABLE');
  assert.equal(formatStageDuration(-5), 'NOT_AVAILABLE');
});

test('the stage heading uses the real number of stages', () => {
  assert.equal(stageTableHeading(28), 'All 28 pipeline stages');
  assert.equal(stageTableHeading(20), 'All 20 pipeline stages');
  assert.equal(stageTableHeading(1), 'The pipeline stage');
});
