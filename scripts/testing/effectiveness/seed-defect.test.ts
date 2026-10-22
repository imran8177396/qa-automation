import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { add, labelSign } from './seed-defect';

describe('seed defect fixture', () => {
  it('adds two numbers', () => {
    assert.equal(add(2, 2), 4);
  });

  it('labels a positive number', () => {
    assert.equal(labelSign(2), 'positive');
  });
});
