import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  evaluateCorrelationApplicability,
  FIXTURE_SELF_CHECK_ID,
  NO_DISCOVERED_XHR_AND_NO_PAIR,
} from './applicability';
import { applicableTestTypes } from '../discovery/test-types';
import type { QaConfig } from '../types';

const liveConfig = {
  urls: { website: 'https://www.saucedemo.com/', api: 'https://jsonplaceholder.typicode.com' },
  playwright: { enabled: true, baseURL: 'https://www.saucedemo.com', browsers: ['chromium'], headless: true },
  postman: { enabled: true, collectionName: 't', requests: [{ name: 'GET /posts', method: 'GET', path: '/posts' }] },
  workflows: { correlated: [] },
} as unknown as QaConfig;

describe('correlation applicability', () => {
  // These cases assert a live (non-fixture) target. CI exports loopback
  // QA_PLAYWRIGHT_BASE_URL / QA_WEBSITE_URL for its fixture steps, which would
  // flip them onto the fixture path, so clear both here and restore afterwards.
  const savedEnv: Record<string, string | undefined> = {};
  before(() => {
    for (const key of ['QA_PLAYWRIGHT_BASE_URL', 'QA_WEBSITE_URL']) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  });
  after(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('marks Sauce Demo as NOT_APPLICABLE when there is no XHR and no documented pair', () => {
    const result = evaluateCorrelationApplicability(liveConfig, null);
    assert.equal(result.discoveredXhrCount, 0);
    assert.equal(result.documentedPairCount, 0);
    assert.equal(result.validPairs.length, 0);
    assert.equal(result.productCorrelation.status, 'NOT_APPLICABLE');
    assert.match(result.productCorrelation.reason, new RegExp(NO_DISCOVERED_XHR_AND_NO_PAIR.replace(/[↔]/g, '.')));
    assert.equal(result.discoveredNetwork.status, 'NOT_APPLICABLE');
    assert.equal(result.fixtureSelfCheck.status, 'NOT_APPLICABLE');
    assert.equal(result.fixtureSelfCheck.pair.id, FIXTURE_SELF_CHECK_ID);
    assert.match(result.fixtureSelfCheck.reason, /not product-origin coverage/i);
  });

  it('marks observed XHR without a documented pair as REQUIRES_CONFIGURATION', () => {
    const result = evaluateCorrelationApplicability(liveConfig, {
      generatedAt: new Date().toISOString(),
      seedUrl: 'https://www.saucedemo.com/',
      pagesObserved: 1,
      calls: [
        {
          fromPage: 'https://www.saucedemo.com/',
          method: 'GET',
          url: 'https://www.saucedemo.com/observed',
          status: 200,
          resourceType: 'xhr',
          contentType: 'application/json',
          sameOrigin: true,
          applicableTestTypes: applicableTestTypes('api'),
          potentialAction: 'observe',
          evidence: 'observed xhr',
        },
      ],
      categoryStatus: [],
    });
    assert.equal(result.discoveredXhrCount, 1);
    assert.equal(result.productCorrelation.status, 'REQUIRES_CONFIGURATION');
    assert.equal(result.discoveredNetwork.status, 'REQUIRES_CONFIGURATION');
    assert.equal(result.validPairs.length, 0);
  });
});
