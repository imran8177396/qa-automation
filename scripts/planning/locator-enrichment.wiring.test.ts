import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { STAGE_TIMEOUT_MS } from '../orchestrator/stage-timeouts';

const source = fs.readFileSync(path.join(__dirname, 'write-planned-checks.ts'), 'utf8');

test('the inventory planning path supplies the discovery locators and de-duplicates shared elements together', () => {
  assert.match(source, /generateFromInventory\([^)]*loadLocatorsFromUiInventory\(\)\)/);
  assert.match(source, /dedupeSharedElementChecks\(/);
});

test('the e2e stage ceiling is bounded so a runaway suite cannot hold the pipeline for hours', () => {
  assert.equal(STAGE_TIMEOUT_MS.e2e, 120 * 60_000);
});
