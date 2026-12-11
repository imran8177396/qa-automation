import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_FLAKY_POLICY,
  buildDefectRecord,
  detectFlaky,
  durationTrend,
  failureRateTrend,
  flakyPolicyFromConfig,
  recommendedActionFor,
  regressionImpact,
} from './lifecycle';

const evidence = [{ kind: 'screenshot', path: 'reports/evidence/shot.png', availability: 'captured' as const }];

describe('defect lifecycle', () => {
  it('raises a configured minimum of one observation to two', () => {
    assert.equal(flakyPolicyFromConfig({ windowSize: 4, minimumObservations: 1 }).minimumObservations, 2);
    assert.equal(flakyPolicyFromConfig({ windowSize: 4, minimumObservations: 4 }).windowSize, 4);
  });

  it('does not call a single failure flaky', () => {
    const result = detectFlaky(
      [{ runId: 'r1', status: 'FAIL', timestamp: 't', durationMs: 10 }],
      DEFAULT_FLAKY_POLICY
    );
    assert.equal(result.flaky, false);
    assert.match(result.reason, /not flaky/i);
  });

  it('marks flaky only after the minimum observations contain both outcomes', () => {
    const observations = [
      { runId: 'r1', status: 'FAIL' as const, timestamp: 't1', durationMs: 10 },
      { runId: 'r2', status: 'PASS' as const, timestamp: 't2', durationMs: 12 },
      { runId: 'r3', status: 'FAIL' as const, timestamp: 't3', durationMs: 11 },
    ];
    const result = detectFlaky(observations, { windowSize: 5, minimumObservations: 3 });
    assert.equal(result.flaky, true);
    const record = buildDefectRecord({
      defectId: 'DEF-1',
      testCaseId: 'TC-1',
      attemptId: 'attempt-1',
      findingId: 'FND-1',
      evidence,
      retestResult: 'PASS',
      retestRunId: 'retest-1',
      retestEnvironment: 'staging',
      observations,
      probableCause: 'locator race',
    });
    assert.equal(record.originalStatus, 'FAIL');
    assert.equal(record.retestOutcome, 'INTERMITTENT');
    assert.equal(record.rootCause.kind, 'hypothesis');
    assert.equal(record.recurrenceCount, 2);
  });

  it('confirms a fix only when the retest passed and the window is not flaky', () => {
    const record = buildDefectRecord({
      defectId: 'DEF-2',
      testCaseId: 'TC-2',
      attemptId: 'attempt-2',
      findingId: 'FND-2',
      evidence,
      fixedBuild: 'build-9',
      retestResult: 'PASS',
      retestRunId: 'retest-2',
      retestEnvironment: 'staging',
      observations: [
        { runId: 'a', status: 'PASS', timestamp: 't1', durationMs: 5 },
        { runId: 'b', status: 'PASS', timestamp: 't2', durationMs: 6 },
        { runId: 'c', status: 'PASS', timestamp: 't3', durationMs: 5 },
      ],
      rootCauseConfirmed: true,
      probableCause: 'missing rel was added',
      requirementIds: ['REQ-1'],
      regressionTests: [{ id: 'REG-1', result: 'PASS' }],
    });
    assert.equal(record.retestOutcome, 'CONFIRMED_FIXED');
    assert.equal(record.defectStatus, 'FIXED');
    assert.equal(record.fixedBuild, 'build-9');
    assert.equal(record.rootCause.kind, 'confirmed');
    assert.deepEqual(record.requirementIds, ['REQ-1']);
    assert.equal(record.originalStatus, 'FAIL');
  });

  it('records unable to retest and still failing without replacing the original failure', () => {
    const unable = buildDefectRecord({
      defectId: 'DEF-3',
      testCaseId: 'TC-3',
      attemptId: 'attempt-3',
      findingId: 'FND-3',
      evidence: [],
      retestResult: 'NOT_EXECUTED',
    });
    assert.equal(unable.retestOutcome, 'UNABLE_TO_RETEST');
    assert.equal(unable.originalStatus, 'FAIL');
    const still = buildDefectRecord({
      defectId: 'DEF-4',
      testCaseId: 'TC-4',
      attemptId: 'attempt-4',
      findingId: 'FND-4',
      evidence,
      retestResult: 'FAIL',
      retestRunId: 'retest-4',
      observations: [
        { runId: 'a', status: 'FAIL', timestamp: 't', durationMs: 1 },
        { runId: 'b', status: 'FAIL', timestamp: 't', durationMs: 1 },
        { runId: 'c', status: 'FAIL', timestamp: 't', durationMs: 1 },
      ],
      relatedFindings: [
        { findingId: 'FND-4', signature: 'missing rel' },
        { findingId: 'FND-9', signature: 'missing rel' },
      ],
      signature: 'missing rel',
    });
    assert.equal(still.retestOutcome, 'STILL_FAILING');
    assert.equal(still.duplicateSuggestions[0]?.findingId, 'FND-9');
    assert.equal(still.defectStatus, 'RETESTED');
  });

  it('writes an action that names the finding, evidence, and retest requirement', () => {
    const record = buildDefectRecord({
      defectId: 'DEF-5',
      testCaseId: 'TC-5',
      attemptId: 'attempt-5',
      findingId: 'FND-5',
      evidence,
      retestResult: 'FAIL',
      retestRunId: 'retest-5',
      retestEnvironment: 'production',
    });
    const action = recommendedActionFor(record);
    assert.equal(action.findingId, 'FND-5');
    assert.match(action.problem, /TC-5/);
    assert.match(action.evidence, /shot\.png/);
    assert.match(action.acceptanceCriteria, /without weakening/);
    assert.match(action.retestRequirement, /retest-5/);
    assert.match(action.investigation, /hypothesis/);
  });

  it('does not invent a trend from a single duration or failure rate', () => {
    assert.equal(failureRateTrend([{ executed: 4, failed: 1 }]).direction, 'not_enough_data');
    assert.equal(durationTrend([{ durationMs: 10 }]).direction, 'not_enough_data');
    assert.equal(failureRateTrend([{ executed: 4, failed: 1 }, { executed: 4, failed: 3 }]).direction, 'up');
    assert.equal(durationTrend([{ durationMs: 30 }, { durationMs: 10 }]).direction, 'down');
    const impact = regressionImpact([
      buildDefectRecord({
        defectId: 'DEF-6',
        testCaseId: 'TC-6',
        attemptId: 'attempt-6',
        findingId: 'FND-6',
        evidence,
        regressionTests: [
          { id: 'REG-A', result: 'FAIL' },
          { id: 'REG-B', result: 'NOT_EXECUTED' },
        ],
      }),
    ]);
    assert.equal(impact.selected, 2);
    assert.equal(impact.failed, 1);
    assert.equal(impact.notExecuted, 1);
  });
});
