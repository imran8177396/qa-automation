import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { PATHS } from './paths';
import { CLEAN_ALLOWLIST_RELATIVE, isAllowlistedCleanTarget, listCleanAllowlistTargets } from './clean-test-data';
import { describeInvalidWebsiteUrl, resolveOrchestratorUrl, stripWebsiteTargetArgs } from '../orchestrator/resolve-url';
import {
  parsePersistableWebsiteUrl,
  persistCliWebsiteUrl,
  persistLastTargetUrl,
  readLastTargetUrl,
  websiteTargetEnv,
} from './last-target';

function tmpFile(label: string): string {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), `qa-last-target-${label}-`)), 'qa.last-target.json');
}

describe('parsePersistableWebsiteUrl', () => {
  it('accepts http(s) URLs and rejects invalid values', () => {
    assert.equal(parsePersistableWebsiteUrl('https://example.test/app'), 'https://example.test/app');
    assert.equal(parsePersistableWebsiteUrl('http://example.test'), 'http://example.test');
    assert.equal(parsePersistableWebsiteUrl('ftp://example.test'), null);
    assert.equal(parsePersistableWebsiteUrl('not-a-url'), null);
    assert.equal(parsePersistableWebsiteUrl(''), null);
  });

  it('strips username and password before returning a persistable URL', () => {
    const cleaned = parsePersistableWebsiteUrl('https://user:pass@example.com/path?q=1#hash');
    assert.ok(cleaned);
    assert.equal(cleaned, 'https://example.com/path?q=1#hash');
    assert.doesNotMatch(cleaned, /user/);
    assert.doesNotMatch(cleaned, /pass/);
  });

  it('collapses repeated slashes in the path and leaves the query alone', () => {
    assert.equal(parsePersistableWebsiteUrl('https://www.example.test//'), 'https://www.example.test/');
    assert.equal(parsePersistableWebsiteUrl('https://example.test/a//b///c'), 'https://example.test/a/b/c');
    assert.equal(parsePersistableWebsiteUrl('https://example.test//?next=//x'), 'https://example.test/?next=//x');
    assert.equal(parsePersistableWebsiteUrl('https://user:pw@example.test//a'), 'https://example.test/a');
  });

  it('ignores loopback unless explicitly allowed', () => {
    assert.equal(parsePersistableWebsiteUrl('http://127.0.0.1:4173/'), null);
    assert.equal(parsePersistableWebsiteUrl('http://localhost:4173/'), null);
    assert.equal(
      parsePersistableWebsiteUrl('http://127.0.0.1:4173/', { allowLoopback: true }),
      'http://127.0.0.1:4173/'
    );
  });
});

describe('describeInvalidWebsiteUrl', () => {
  it('accepts usable http(s) targets, including loopback and query strings', () => {
    assert.equal(describeInvalidWebsiteUrl('https://cyberify.co/'), null);
    assert.equal(describeInvalidWebsiteUrl('http://www.example.test/app'), null);
    assert.equal(describeInvalidWebsiteUrl('http://127.0.0.1:4173/'), null);
    assert.equal(describeInvalidWebsiteUrl('http://localhost:4173/'), null);
    assert.equal(describeInvalidWebsiteUrl('https://example.test/?next=https://other.test/'), null);
  });

  it('rejects a doubled scheme and suggests the corrected URL', () => {
    const reason = describeInvalidWebsiteUrl('https://https://cyberify.co//');
    assert.ok(reason);
    assert.match(reason, /host reads as "https"/);
    assert.match(reason, /Did you mean https:\/\/cyberify\.co\/ \?/);

    const httpFirst = describeInvalidWebsiteUrl('http://https://www.example.test/');
    assert.ok(httpFirst);
    assert.match(httpFirst, /Did you mean https:\/\/www\.example\.test\/ \?/);

    assert.ok(describeInvalidWebsiteUrl('https://https/cyberify.co/'));
  });

  it('rejects empty, non-URL, non-http(s), and pasted-twice values', () => {
    assert.ok(describeInvalidWebsiteUrl(''));
    assert.ok(describeInvalidWebsiteUrl('not-a-url'));
    assert.ok(describeInvalidWebsiteUrl('ftp://example.test/'));
    assert.ok(describeInvalidWebsiteUrl('https://example.test/https://example.test/'));
  });
});

describe('doubled-scheme targets are never persisted or reused', () => {
  it('parsePersistableWebsiteUrl returns null for a doubled scheme', () => {
    assert.equal(parsePersistableWebsiteUrl('https://https://cyberify.co//'), null);
    assert.equal(parsePersistableWebsiteUrl('https://https://cyberify.co//', { allowLoopback: true }), null);
  });

  it('persistCliWebsiteUrl does not overwrite the file, and a stored bad value reads as null', () => {
    const filePath = tmpFile('doubled-scheme');
    assert.equal(persistCliWebsiteUrl('https://https://cyberify.co//', { filePath }), null);
    assert.equal(fs.existsSync(filePath), false);

    fs.writeFileSync(
      filePath,
      JSON.stringify({ websiteUrl: 'https://https/cyberify.co/', updatedAt: '2026-12-09T17:35:18.352Z', source: 'cli-url' }),
      'utf8'
    );
    assert.equal(readLastTargetUrl(filePath), null);
  });
});

describe('last-target persist file', () => {
  it('writes a validated URL and replaces the previous target', () => {
    const filePath = tmpFile('replace');
    const first = persistCliWebsiteUrl('https://first.example/', { filePath, now: new Date('2026-09-18T12:00:00.000Z') });
    assert.deepEqual(first, {
      websiteUrl: 'https://first.example/',
      updatedAt: '2026-09-18T12:00:00.000Z',
      source: 'cli-url',
    });
    assert.equal(readLastTargetUrl(filePath), 'https://first.example/');

    const second = persistCliWebsiteUrl('https://second.example/path', { filePath, now: new Date('2026-09-18T13:00:00.000Z') });
    assert.equal(second?.websiteUrl, 'https://second.example/path');
    assert.equal(readLastTargetUrl(filePath), 'https://second.example/path');
    const stored = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { websiteUrl: string };
    assert.equal(stored.websiteUrl, 'https://second.example/path');
  });

  it('never persists URL userinfo', () => {
    const filePath = tmpFile('userinfo');
    const recorded = persistCliWebsiteUrl('https://user:pass@example.com/path', { filePath });
    assert.ok(recorded);
    assert.doesNotMatch(recorded.websiteUrl, /user/);
    assert.doesNotMatch(recorded.websiteUrl, /pass/);
    const stored = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { websiteUrl: string };
    assert.equal(stored.websiteUrl, 'https://example.com/path');
    assert.doesNotMatch(stored.websiteUrl, /user/);
    assert.doesNotMatch(stored.websiteUrl, /pass/);
  });

  it('does not persist invalid URLs and does not write a file', () => {
    const filePath = tmpFile('invalid');
    assert.equal(persistCliWebsiteUrl('javascript:alert(1)', { filePath }), null);
    assert.equal(persistLastTargetUrl('not-a-url', 'cli-url', { filePath, allowLoopback: true }), null);
    assert.equal(fs.existsSync(filePath), false);
    assert.equal(readLastTargetUrl(filePath), null);
  });

  it('falls through when the persist file is missing', () => {
    const missing = path.join(os.tmpdir(), `qa-last-target-missing-${Date.now()}`, 'qa.last-target.json');
    assert.equal(readLastTargetUrl(missing), null);
    const url = resolveOrchestratorUrl({
      lastTargetUrl: readLastTargetUrl(missing),
      websiteUrl: 'https://www.saucedemo.com/',
      playwrightBaseUrl: 'https://www.saucedemo.com',
    });
    assert.equal(url, 'https://www.saucedemo.com/');
  });

  it('persists an explicit loopback CLI URL and refuses implicit loopback writes', () => {
    const filePath = tmpFile('loopback');
    assert.equal(persistLastTargetUrl('http://127.0.0.1:4173/', 'cli-url', { filePath }), null);
    const recorded = persistCliWebsiteUrl('http://127.0.0.1:4173/', { filePath });
    assert.equal(recorded?.websiteUrl, 'http://127.0.0.1:4173/');
    assert.equal(readLastTargetUrl(filePath), 'http://127.0.0.1:4173/');
  });
});

describe('resolveOrchestratorUrl last-target order', () => {
  it('prefers CLI, then Playwright env, then website env, then last-target, then seed, then loopback, then config', () => {
    const last = 'https://persisted.example/';
    const seed = 'https://seed.example/';
    const loopback = 'http://127.0.0.1:4173';
    const website = 'https://www.saucedemo.com/';

    assert.equal(
      resolveOrchestratorUrl({
        cliUrl: 'https://cli.example/',
        playwrightEnvUrl: 'https://pw.example/',
        envUrl: 'https://env.example/',
        lastTargetUrl: last,
        existingSeed: seed,
        playwrightBaseUrl: loopback,
        websiteUrl: website,
      }),
      'https://cli.example/'
    );
    assert.equal(
      resolveOrchestratorUrl({
        playwrightEnvUrl: 'https://pw.example/',
        envUrl: 'https://env.example/',
        lastTargetUrl: last,
        existingSeed: seed,
        playwrightBaseUrl: loopback,
        websiteUrl: website,
      }),
      'https://pw.example/'
    );
    assert.equal(
      resolveOrchestratorUrl({
        envUrl: 'https://env.example/',
        lastTargetUrl: last,
        existingSeed: seed,
        playwrightBaseUrl: loopback,
        websiteUrl: website,
      }),
      'https://env.example/'
    );
    assert.equal(
      resolveOrchestratorUrl({
        lastTargetUrl: last,
        existingSeed: seed,
        playwrightBaseUrl: loopback,
        websiteUrl: website,
      }),
      last
    );
    assert.equal(
      resolveOrchestratorUrl({
        existingSeed: seed,
        playwrightBaseUrl: loopback,
        websiteUrl: website,
      }),
      seed
    );
    assert.equal(
      resolveOrchestratorUrl({
        playwrightBaseUrl: loopback,
        websiteUrl: website,
      }),
      'http://127.0.0.1:4173/'
    );
    assert.equal(resolveOrchestratorUrl({ websiteUrl: website }), website);
  });
});

describe('websiteTargetEnv', () => {
  it('strips --url and positional website targets from leftover Playwright args', () => {
    assert.deepEqual(
      stripWebsiteTargetArgs(['--url=https://example.test/', '--headed', '--approve-baseline-update']),
      ['--headed', '--approve-baseline-update']
    );
    assert.deepEqual(stripWebsiteTargetArgs(['https://example.test/', '--debug']), ['--debug']);
    assert.deepEqual(stripWebsiteTargetArgs(['--url', 'https://your-site.com/', '--headed']), ['--headed']);
  });

  it('sets both QA_WEBSITE_URL and QA_PLAYWRIGHT_BASE_URL from the resolved URL', () => {
    assert.deepEqual(websiteTargetEnv('https://example.test'), {
      QA_WEBSITE_URL: 'https://example.test/',
      QA_PLAYWRIGHT_BASE_URL: 'https://example.test',
    });
    assert.deepEqual(websiteTargetEnv('https://example.test/'), {
      QA_WEBSITE_URL: 'https://example.test/',
      QA_PLAYWRIGHT_BASE_URL: 'https://example.test',
    });
  });

  it('strips userinfo before copying into env', () => {
    const env = websiteTargetEnv('https://user:pass@example.com/path');
    assert.doesNotMatch(env.QA_WEBSITE_URL, /user/);
    assert.doesNotMatch(env.QA_WEBSITE_URL, /pass/);
    assert.doesNotMatch(env.QA_PLAYWRIGHT_BASE_URL, /user/);
    assert.doesNotMatch(env.QA_PLAYWRIGHT_BASE_URL, /pass/);
    assert.equal(env.QA_WEBSITE_URL, 'https://example.com/path/');
    assert.equal(env.QA_PLAYWRIGHT_BASE_URL, 'https://example.com/path');
  });
});

describe('qa:clean does not delete last-target', () => {
  it('keeps qa.last-target.json off the clean allowlist', () => {
    assert.equal(PATHS.lastTarget, path.join(PATHS.root, 'qa.last-target.json'));
    assert.equal((CLEAN_ALLOWLIST_RELATIVE as readonly string[]).includes('qa.last-target.json'), false);
    const relatives = listCleanAllowlistTargets().map((target) =>
      path.relative(PATHS.root, target).replace(/\\/g, '/')
    );
    assert.equal(relatives.includes('qa.last-target.json'), false);
    assert.equal(isAllowlistedCleanTarget(PATHS.lastTarget), false);
  });
});
