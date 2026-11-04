import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { STAGE_TIMEOUT_MS } from '../orchestrator/stage-timeouts';

test('the inventory planning path supplies the discovery locators, so element checks can run', () => {
  const source = fs.readFileSync(path.join(__dirname, 'write-planned-checks.ts'), 'utf8');
  assert.match(source, /generateFromInventory\([^)]*loadLocatorsFromUiInventory\(\)\)/);
});

test('the e2e stage ceiling leaves room for the enriched check set', () => {
  assert.ok((STAGE_TIMEOUT_MS.e2e ?? 0) >= 180 * 60_000);
});
