import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it } from 'node:test';
import { classifyMutant, classifyStatus, isDisposableSandbox, scoreFromCounts, emptyCounts } from './classify';
import { buildLabPlan } from './plan';

describe('effectiveness classification', () => {
  it('maps Stryker statuses onto the five classes', () => {
    assert.equal(classifyStatus('Killed'), 'killed');
    assert.equal(classifyStatus('Survived'), 'survived');
    assert.equal(classifyStatus('Timeout'), 'timed-out');
    assert.equal(classifyStatus('CompileError'), 'invalid');
    assert.equal(classifyStatus('NoCoverage'), 'not-run');
    assert.equal(classifyStatus('Pending'), 'not-run');
  });

  it('links a survivor to the selected tests without inventing an expected result', () => {
    const row = classifyMutant(
      'scripts/testing/effectiveness/seed-defect.ts',
      { id: '1', mutatorName: 'ConditionalExpression', status: 'Survived', location: { start: { line: 12 } } },
      ['scripts/testing/effectiveness/seed-defect.test.ts']
    );
    assert.equal(row.status, 'survived');
    assert.match(row.gap ?? '', /not a product defect/);
    assert.match(row.gap ?? '', /not invented/);
    assert.deepEqual(row.tests, ['scripts/testing/effectiveness/seed-defect.test.ts']);
  });

  it('calculates score from killed and survived only', () => {
    const counts = emptyCounts();
    counts.killed = 1;
    counts.survived = 1;
    counts['timed-out'] = 2;
    const scored = scoreFromCounts(counts);
    assert.equal(scored.score, 50);
    assert.equal(scored.timeoutRate, 50);
    assert.equal(scoreFromCounts(emptyCounts()).score, null);
  });

  it('refuses to treat the project root as a disposable sandbox', () => {
    const root = path.join(os.tmpdir(), 'qa-lab');
    assert.equal(isDisposableSandbox(root, root), false);
    assert.equal(isDisposableSandbox(path.join(root, '.stryker-tmp'), root), true);
  });

  it('keeps the smoke plan off the working tree and on the fixture file', () => {
    const plan = buildLabPlan('smoke');
    assert.equal(plan.inPlace, false);
    assert.equal(plan.cleanTempDir, 'always');
    assert.deepEqual(plan.mutate, ['scripts/testing/effectiveness/seed-defect.ts']);
    assert.equal(plan.mutate.includes('tests/e2e'), false);
    assert.ok(plan.exclusions.includes('fixtures/site'));
    assert.ok(plan.exclusions.includes('.env'));
  });

  it('removes a disposable sandbox directory and leaves other paths alone', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-eff-'));
    const sandbox = path.join(root, '.stryker-tmp');
    fs.mkdirSync(sandbox);
    fs.writeFileSync(path.join(sandbox, 'mutant.js'), 'mutant');
    assert.equal(isDisposableSandbox(sandbox, root), true);
    fs.rmSync(sandbox, { recursive: true, force: true });
    assert.equal(fs.existsSync(sandbox), false);
    assert.equal(fs.existsSync(root), true);
    fs.rmSync(root, { recursive: true, force: true });
  });
});
