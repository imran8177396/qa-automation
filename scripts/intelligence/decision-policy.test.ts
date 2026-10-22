import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { QA_DECISION_POLICY, isTypeOnlyDestructiveSelection } from './decision-policy';

describe('QA decision policy', () => {
  it('states the five-layer rule', () => {
    assert.match(QA_DECISION_POLICY, /classification determines which tests are relevant/i);
    assert.match(QA_DECISION_POLICY, /discovered capabilities determine which tests are applicable/i);
    assert.match(QA_DECISION_POLICY, /prerequisites determine whether they can run/i);
    assert.match(QA_DECISION_POLICY, /safety policies determine whether they are permitted/i);
    assert.match(QA_DECISION_POLICY, /actual evidence determines the result/i);
  });

  it('rejects payment SELECTED from website type alone', () => {
    assert.equal(
      isTypeOnlyDestructiveSelection({
        safety: 'destructive-forbidden',
        decision: 'SELECTED',
        observedRequiredFeatures: 0,
      }),
      true
    );
    assert.equal(
      isTypeOnlyDestructiveSelection({
        safety: 'destructive-forbidden',
        decision: 'BLOCKED',
        observedRequiredFeatures: 1,
      }),
      false
    );
  });
});
