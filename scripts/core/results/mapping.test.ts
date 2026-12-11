import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HISTORICAL_STATUS_MAP, mapHistoricalStatus } from './mapping';
import { CANONICAL_OUTCOME_STATUSES } from './types';

describe('historical status mapping', () => {
  it('maps known non-FAIL statuses through HISTORICAL_STATUS_MAP without reinterpretation', () => {
    assert.equal(mapHistoricalStatus({ sourceStatus: 'PASS', assertionRan: true, evidencePresent: true }).canonicalStatus, 'PASSED');
    assert.equal(mapHistoricalStatus({ sourceStatus: 'passed', assertionRan: true, evidencePresent: true }).canonicalStatus, 'PASSED');
    assert.equal(mapHistoricalStatus({ sourceStatus: 'SKIPPED', assertionRan: false, evidencePresent: false }).canonicalStatus, 'SKIPPED');
    assert.equal(mapHistoricalStatus({ sourceStatus: 'BLOCKED', assertionRan: false, evidencePresent: false }).canonicalStatus, 'BLOCKED');
    assert.equal(mapHistoricalStatus({ sourceStatus: 'NOT_TESTED', assertionRan: false, evidencePresent: false }).canonicalStatus, 'NOT_EXECUTED');
    assert.equal(mapHistoricalStatus({ sourceStatus: 'CANCELLED', assertionRan: false, evidencePresent: false }).canonicalStatus, 'NOT_EXECUTED');
    assert.equal(mapHistoricalStatus({ sourceStatus: 'REQUIRES_CONFIGURATION', assertionRan: false, evidencePresent: false }).canonicalStatus, 'BLOCKED');
    assert.equal(mapHistoricalStatus({ sourceStatus: 'NOT_APPLICABLE', assertionRan: false, evidencePresent: false }).canonicalStatus, 'NOT_APPLICABLE');
    assert.equal(mapHistoricalStatus({ sourceStatus: 'TIMEOUT', assertionRan: false, evidencePresent: true }).canonicalStatus, 'ERROR_ENVIRONMENT');
    assert.equal(mapHistoricalStatus({ sourceStatus: 'TIMEDOUT', assertionRan: false, evidencePresent: true }).canonicalStatus, 'ERROR_ENVIRONMENT');
    assert.equal(mapHistoricalStatus({ sourceStatus: 'FLAKY', assertionRan: true, evidencePresent: true }).canonicalStatus, 'NEEDS_REVIEW');
    assert.equal(mapHistoricalStatus({ sourceStatus: 'UNKNOWN', assertionRan: true, evidencePresent: true }).canonicalStatus, 'NEEDS_REVIEW');
    assert.equal(mapHistoricalStatus({ sourceStatus: 'RECORDED', assertionRan: true, evidencePresent: true }).canonicalStatus, 'NEEDS_REVIEW');
  });

  it('keeps unclassified FAIL as NEEDS_REVIEW, never FAILED_PRODUCT', () => {
    const mapped = mapHistoricalStatus({
      sourceStatus: 'FAIL',
      assertionRan: true,
      evidencePresent: true,
    });
    assert.equal(HISTORICAL_STATUS_MAP.FAIL, 'NEEDS_REVIEW');
    assert.equal(mapped.canonicalStatus, 'NEEDS_REVIEW');
    assert.notEqual(mapped.canonicalStatus, 'FAILED_PRODUCT');
    assert.notEqual(mapped.canonicalStatus, 'PASSED');
  });

  it('does not map FAIL to FAILED_PRODUCT when an assertion never ran', () => {
    const mapped = mapHistoricalStatus({
      sourceStatus: 'FAIL',
      assertionRan: false,
      evidencePresent: true,
      ownerClassification: 'APPLICATION',
    });
    assert.equal(mapped.canonicalStatus, 'NEEDS_REVIEW');
    assert.match(mapped.mappingReason, /assertion never ran/i);
  });

  it('maps a network/DNS FAIL to ERROR_ENVIRONMENT even though no assertion ran', () => {
    const mapped = mapHistoricalStatus({
      sourceStatus: 'FAIL',
      assertionRan: false,
      evidencePresent: true,
      failureClass: 'NETWORK_ERROR',
    });
    assert.equal(mapped.canonicalStatus, 'ERROR_ENVIRONMENT');
    assert.equal(mapped.failureCategory, 'ENVIRONMENT');
    assert.match(mapped.mappingReason, /NETWORK_ERROR/);
  });

  it('does not map FAIL to FAILED_PRODUCT when evidence is missing', () => {
    const mapped = mapHistoricalStatus({
      sourceStatus: 'FAIL',
      assertionRan: true,
      evidencePresent: false,
      ownerClassification: 'APPLICATION',
    });
    assert.equal(mapped.canonicalStatus, 'NEEDS_REVIEW');
    assert.match(mapped.mappingReason, /evidence was missing/i);
  });

  it('maps FAIL to FAILED_PRODUCT only with assertion, evidence, and APPLICATION owner', () => {
    const mapped = mapHistoricalStatus({
      sourceStatus: 'FAIL',
      assertionRan: true,
      evidencePresent: true,
      ownerClassification: 'APPLICATION',
    });
    assert.equal(mapped.canonicalStatus, 'FAILED_PRODUCT');
    assert.equal(mapped.failureCategory, 'PRODUCT');
  });

  it('does not infer a product failure from an infrastructure owner', () => {
    const mapped = mapHistoricalStatus({
      sourceStatus: 'FAIL',
      assertionRan: true,
      evidencePresent: true,
      ownerClassification: 'ENVIRONMENT',
    });
    assert.equal(mapped.canonicalStatus, 'ERROR_ENVIRONMENT');
    assert.notEqual(mapped.canonicalStatus, 'FAILED_PRODUCT');
  });

  it('maps AUTOMATION / TEST_DATA owners to ERROR_AUTOMATION', () => {
    assert.equal(
      mapHistoricalStatus({
        sourceStatus: 'FAILED',
        assertionRan: true,
        evidencePresent: true,
        ownerClassification: 'AUTOMATION',
      }).canonicalStatus,
      'ERROR_AUTOMATION'
    );
    assert.equal(
      mapHistoricalStatus({
        sourceStatus: 'FAIL',
        assertionRan: true,
        evidencePresent: true,
        ownerClassification: 'TEST_DATA',
      }).canonicalStatus,
      'ERROR_AUTOMATION'
    );
  });

  it('maps CONFIGURATION owner FAIL to BLOCKED', () => {
    const mapped = mapHistoricalStatus({
      sourceStatus: 'FAIL',
      assertionRan: true,
      evidencePresent: true,
      ownerClassification: 'CONFIGURATION',
    });
    assert.equal(mapped.canonicalStatus, 'BLOCKED');
    assert.equal(mapped.failureCategory, 'CONFIGURATION');
  });

  it('maps unclassified ASSERTION_FAILURE with evidence to FAILED_PRODUCT', () => {
    const mapped = mapHistoricalStatus({
      sourceStatus: 'FAIL',
      assertionRan: true,
      evidencePresent: true,
      failureClass: 'ASSERTION_FAILURE',
    });
    assert.equal(mapped.canonicalStatus, 'FAILED_PRODUCT');
  });

  it('maps unclassified NAVIGATION_TIMEOUT to ERROR_ENVIRONMENT, not FAILED_PRODUCT', () => {
    const mapped = mapHistoricalStatus({
      sourceStatus: 'FAIL',
      assertionRan: true,
      evidencePresent: true,
      failureClass: 'NAVIGATION_TIMEOUT',
    });
    assert.equal(mapped.canonicalStatus, 'ERROR_ENVIRONMENT');
    assert.notEqual(mapped.canonicalStatus, 'FAILED_PRODUCT');
  });

  it('does not silently map unknown historical statuses to PASSED or FAILED_PRODUCT', () => {
    const mapped = mapHistoricalStatus({
      sourceStatus: 'WEIRD_LEGACY',
      assertionRan: true,
      evidencePresent: true,
      ownerClassification: 'APPLICATION',
    });
    assert.equal(mapped.canonicalStatus, 'NEEDS_REVIEW');
    assert.match(mapped.mappingReason, /not reinterpreted/);
  });

  it('every HISTORICAL_STATUS_MAP value is a canonical outcome status', () => {
    for (const value of Object.values(HISTORICAL_STATUS_MAP)) {
      assert.ok((CANONICAL_OUTCOME_STATUSES as readonly string[]).includes(value), value);
    }
  });
});
