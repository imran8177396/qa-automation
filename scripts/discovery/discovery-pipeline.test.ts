import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFixtureServer } from '../testing/serve-fixture-site';
import { isPlaywrightBrowserInstalled, MISSING_CHROMIUM_UNIT_REASON } from '../lib/playwright-browsers';
import { runPhasedDiscovery } from './discovery-pipeline';
import { resolveDiscoveryConfig } from '../core/scope';
import { resolveSafetyConfig } from '../core/safety-policy';
import { readPublicClassification } from '../intelligence/public-classification';
import { emptyIntelligenceArtifacts } from '../intelligence/load-artifacts';
import { classifyWebsite } from '../intelligence/site-classify';
import { diffClassifications } from '../intelligence/classification-refresh';
import { planQaStrategy } from '../intelligence/plan-execution';
import { resolveStagePlanSkip } from '../intelligence/orchestrator-bridge';

test(
  'runPhasedDiscovery() runs public pass then authenticated pass and merges inventories',
  { timeout: 120000 },
  async () => {
    assert.ok(isPlaywrightBrowserInstalled('chromium'), MISSING_CHROMIUM_UNIT_REASON);
    const server = await startFixtureServer();
    const options = {
      ...resolveDiscoveryConfig({ maxPages: 12, maxDepth: 2, useSitemap: false }),
      safety: resolveSafetyConfig(),
    };
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-discovery-'));
    const outputs = {
      publicClassificationFile: path.join(tmp, 'intelligence', 'public-classification.json'),
      sessionDir: path.join(tmp, 'auth'),
    };

    try {
      const withoutCreds = await runPhasedDiscovery(
        `${server.url}/login.html`,
        {
          ...options,
          credentials: null,
        },
        outputs
      );
      const publicDiscovery = withoutCreds.result;
      assert.equal(publicDiscovery.auth?.succeeded, false);
      assert.ok(
        publicDiscovery.pages.every(
          (page) => page.inventoryAuthentication !== 'AUTHENTICATED' || page.access === 'authenticated'
        ),
        'no authenticated inventory scope without credentials'
      );
      assert.equal(
        publicDiscovery.pages.some((page) => /authed\.html/.test(page.url)),
        false
      );

      const phased = await runPhasedDiscovery(
        `${server.url}/login.html`,
        {
          ...options,
          credentials: { username: 'fixture-user', password: 'fixture-pass' },
        },
        outputs
      );
      const discovery = phased.result;
      assert.equal(discovery.auth?.succeeded, true);
      const authedPage = discovery.pages.find((page) => /authed\.html/.test(page.url));
      assert.ok(authedPage, 'authenticated-only routes must appear after merge');
      assert.equal(authedPage?.inventoryAuthentication, 'AUTHENTICATED');
      const loginPage = discovery.pages.find((page) => /login\.html/.test(page.url));
      assert.equal(loginPage?.inventoryAuthentication, 'PUBLIC');

      const publicClassification = readPublicClassification(outputs.publicClassificationFile);
      assert.ok(publicClassification, 'public-only classification must be written before auth merge');
      const mergedClassification = classifyWebsite(
        { ...emptyIntelligenceArtifacts(), discovery },
        { now: discovery.crawledAt }
      );
      const refresh = diffClassifications(publicClassification, mergedClassification);
      assert.equal(refresh.compared, true);
      const plan = planQaStrategy({
        classification: mergedClassification,
        websiteUrlPresent: true,
        discoveryArtifactsPresent: true,
        credentialsPresent: true,
      });
      assert.equal(resolveStagePlanSkip('e2e', plan), null);
      assert.equal(resolveStagePlanSkip('coverage', plan), null);
      assert.ok(plan.decisions.every((row) => row.reason && row.evidenceRefs.length > 0));
      if (refresh.updated) {
        assert.notEqual(publicClassification.primaryType, mergedClassification.primaryType);
      }
    } finally {
      await server.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
);
