import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mulberry32 } from '../../exploration/rng';
import { add } from './seed-defect';

const SEED = 11;
const RUNS = 20;

describe('seeded property of add', () => {
  it('is commutative for a bounded seeded sample', () => {
    const next = mulberry32(SEED);
    for (let i = 0; i < RUNS; i += 1) {
      const left = Math.floor(next() * 40) - 10;
      const right = Math.floor(next() * 40) - 10;
      assert.equal(add(left, right), add(right, left));
    }
  });

  it('replays the same samples for the same seed', () => {
    const first = mulberry32(SEED)();
    const second = mulberry32(SEED)();
    assert.equal(first, second);
  });
});
