import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildTargetPolicy, TargetPolicyError } from './policy';
import { resolveActiveTargetProfile } from './runtime';
import { validateTargetCandidates } from './validate';
import type { TargetPolicyConfig } from './types';

const FIXTURE = 'http://127.0.0.1:4173';
const productConfig: TargetPolicyConfig = {
  profile: 'product',
  allowedHosts: ['cyberify.co', 'www.cyberify.co'],
  safety: { allowFormSubmit: false, allowDestructive: false, allowIntrusiveSecurity: false },
};

function build(baseUrl: string, profile: 'product' | 'fixture') {
  return buildTargetPolicy({ projectId: 'p', environmentName: 'development', baseUrl, profile, config: productConfig });
}

describe('fixture target profile', () => {
  it('allows only the loopback base host, even when product hosts are configured', () => {
    const policy = build(FIXTURE, 'fixture');
    assert.equal(policy.profile, 'fixture');
    assert.deepEqual(policy.allowedHosts, ['127.0.0.1']);
    assert.equal(build('http://localhost:4173/', 'fixture').allowedHosts[0], 'localhost');
  });

  it('refuses a non-loopback base host', () => {
    assert.throws(() => build('https://cyberify.co/', 'fixture'), (error: unknown) => {
      assert.ok(error instanceof TargetPolicyError);
      assert.match(error.message, /fixture profile only targets a loopback host.*cyberify\.co is not loopback/);
      return true;
    });
  });

  it('leaves the product profile unchanged: loopback is still refused, product hosts still allowed', () => {
    assert.throws(() => build(FIXTURE, 'product'), /Base host 127\.0\.0\.1 is not in the target policy allowed hosts/);
    assert.deepEqual(build('https://cyberify.co/', 'product').allowedHosts, ['cyberify.co', 'www.cyberify.co']);
  });

  it('validates the CI fixture target that the product policy blocked', () => {
    const candidates = [
      { source: 'playwright-env' as const, url: FIXTURE },
      { source: 'website-env' as const, url: `${FIXTURE}/` },
    ];
    const base = { projectId: 'p', environmentName: 'development', config: productConfig, candidates };
    assert.equal(validateTargetCandidates({ ...base, profile: 'product' }).ok, false);
    const fixture = validateTargetCandidates({ ...base, profile: 'fixture' });
    assert.equal(fixture.ok, true, fixture.errors.join(' '));
    assert.deepEqual(fixture.policy?.allowedHosts, ['127.0.0.1']);
  });
});

describe('resolveActiveTargetProfile (QA_TARGET_PROFILE)', () => {
  // An explicit env object keeps these cases independent of the runner's own QA_TARGET_PROFILE (CI sets fixture).
  const env = (value?: string): NodeJS.ProcessEnv => (value === undefined ? {} : { QA_TARGET_PROFILE: value });

  it('switches to fixture only for the value fixture', () => {
    assert.equal(resolveActiveTargetProfile('product', env('fixture')), 'fixture');
    assert.equal(resolveActiveTargetProfile('product', env(' FIXTURE ')), 'fixture');
    assert.equal(resolveActiveTargetProfile(undefined, env('fixture')), 'fixture');
  });

  it('ignores any other value and keeps the config profile', () => {
    for (const value of [undefined, '', 'demo', 'product', 'fixtures']) {
      assert.equal(resolveActiveTargetProfile('product', env(value)), 'product');
    }
    assert.equal(resolveActiveTargetProfile(undefined, env('demo')), undefined);
  });
});
