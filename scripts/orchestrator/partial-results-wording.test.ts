import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeSalvage } from './salvage-partial-results';
import { formatStageTimeoutReason, stageKeptPartialResults } from './stage-timeouts';
import { buildSuiteRollup } from './suite-rollup';
import type { StageResult } from './types';

const MIN = 60_000;

test('a timeout that kept nothing still says no results were produced', () => {
  const reason = formatStageTimeoutReason('e2e', 90 * MIN);
  assert.match(reason, /no results were produced/);
  assert.equal(stageKeptPartialResults(reason), false);
});

test('a timeout that kept partial results never claims no results were produced', () => {
  const reason =
    formatStageTimeoutReason('e2e', 120 * MIN, true) + describeSalvage([{ suite: 'generated-check', tests: 300 }]);
  assert.doesNotMatch(reason, /no results were produced/);
  assert.match(reason, /stopped before it finished/);
  assert.match(reason, /300 finished test\(s\) in generated-check/);
  assert.match(reason, /NOT_RUN/);
  assert.equal(stageKeptPartialResults(reason), true);
});

test('the suite banner says the stage finished only part of its checks when partial results were kept', () => {
  const stage = (reason: string): StageResult =>
    ({ id: 7, key: 'e2e', name: 'Playwright UI/E2E', status: 'NOT_RUN', exitCode: null, reason }) as unknown as StageResult;
  const partial = formatStageTimeoutReason('e2e', 120 * MIN, true) + describeSalvage([{ suite: 'e2e', tests: 12 }]);
  const kept = buildSuiteRollup([stage(partial)], {}).lines.find((line) => line.label === 'PLAYWRIGHT');
  assert.match(kept?.detail ?? '', /^Playwright UI\/E2E finished only part of its checks — /);
  const none = buildSuiteRollup([stage(formatStageTimeoutReason('e2e', 120 * MIN))], {}).lines.find((line) => line.label === 'PLAYWRIGHT');
  assert.match(none?.detail ?? '', /^Playwright UI\/E2E produced no results — /);
});
