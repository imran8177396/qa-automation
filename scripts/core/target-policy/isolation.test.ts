import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildTargetPolicy, assertProjectActionPermitted, evaluateNavigation, executionBelongsToProject, redactReportText, sessionArtifactMatchesTarget } from './policy';
import { validateTargetCandidates } from './validate';

const SCHIWO = 'https://www.schiwopakistan.com/';
const SAUCE = 'https://www.saucedemo.com/';

function schiwoPolicy() {
  return buildTargetPolicy({
    projectId: 'schiwo-pakistan',
    environmentName: 'production',
    baseUrl: SCHIWO,
    profile: 'product',
    config: {
      profile: 'product',
      allowedHosts: [],
      safety: { allowFormSubmit: false, allowDestructive: false, allowIntrusiveSecurity: false },
    },
  });
}

describe('project target isolation', () => {
  it('keeps Sauce Demo POM results out of a SchiwoPakistan product report', () => {
    const policy = schiwoPolicy();
    const sauce = executionBelongsToProject(
      {
        projectId: 'sauce-demo',
        specFile: 'tests/e2e/home.spec.ts',
        title: 'https://www.saucedemo.com/ login page loads through the LoginPage object @cross-browser',
        targetUrl: SAUCE,
      },
      policy
    );
    const sameProjectSpec = executionBelongsToProject(
      {
        projectId: 'schiwo-pakistan',
        specFile: 'home.spec.ts',
        title: 'login page loads through the LoginPage object @cross-browser',
        targetUrl: SCHIWO,
      },
      policy
    );
    const product = executionBelongsToProject(
      {
        projectId: 'schiwo-pakistan',
        environmentId: 'production',
        specFile: 'generated-check.spec.ts',
        title: 'home page loads',
        targetUrl: SCHIWO,
      },
      policy
    );
    assert.equal(sauce.include, false);
    assert.equal(sameProjectSpec.include, false);
    assert.match(sameProjectSpec.reason, /Sauce Demo/);
    assert.equal(product.include, true);
    const release = [sauce, sameProjectSpec, product].filter((row) => row.include);
    assert.equal(release.length, 1);
  });

  it('runs Sauce Demo POM specs only in an explicit demo profile for that host', () => {
    const demo = buildTargetPolicy({
      projectId: 'sauce-demo',
      environmentName: 'development',
      profile: 'demo',
      baseUrl: SAUCE,
    });
    const included = executionBelongsToProject(
      {
        projectId: 'sauce-demo',
        specFile: 'home.spec.ts',
        title: 'https://www.saucedemo.com/ login page loads through the LoginPage object',
        targetUrl: SAUCE,
      },
      demo
    );
    assert.equal(included.include, true);
    const product = executionBelongsToProject(
      {
        projectId: 'schiwo-pakistan',
        specFile: 'generated-check.spec.ts',
        title: 'https://www.schiwopakistan.com/ home',
        targetUrl: SCHIWO,
      },
      demo
    );
    assert.equal(product.include, false);
  });

  it('does not apply a loopback fixture session artifact to the Schiwo origin', () => {
    assert.equal(
      sessionArtifactMatchesTarget(
        { baseURL: 'http://127.0.0.1:52772', seedUrl: 'http://127.0.0.1:52772/login.html' },
        SCHIWO
      ),
      false
    );
    assert.equal(
      sessionArtifactMatchesTarget({ baseURL: 'http://127.0.0.1:4173/' }, 'http://127.0.0.1:4173/index.html'),
      true
    );
    assert.equal(
      sessionArtifactMatchesTarget({ baseURL: 'http://127.0.0.1:52772' }, 'http://127.0.0.1:4173/'),
      false
    );
    const fixtureRow = executionBelongsToProject(
      { specFile: 'tests/e2e/auth/session-lifecycle.spec.ts', title: 'session lifecycle', targetUrl: 'http://127.0.0.1:52772/' },
      schiwoPolicy()
    );
    assert.equal(fixtureRow.include, false);
  });

  it('fails preflight when the target is missing, conflicting, foreign, or taken from an example', () => {
    const missing = validateTargetCandidates({
      projectId: 'schiwo-pakistan',
      environmentName: 'production',
      candidates: [],
    });
    assert.equal(missing.ok, false);
    assert.match(missing.errors.join(' '), /REQUIRES_CONFIGURATION/);

    const conflict = validateTargetCandidates({
      projectId: 'schiwo-pakistan',
      environmentName: 'production',
      candidates: [
        { source: 'website-env', url: SCHIWO },
        { source: 'last-target', url: SAUCE, projectId: 'schiwo-pakistan' },
      ],
    });
    assert.equal(conflict.ok, false);
    assert.equal(conflict.policy, null);
    assert.match(conflict.errors.join(' '), /disagree/);

    const foreign = validateTargetCandidates({
      projectId: 'schiwo-pakistan',
      environmentName: 'production',
      candidates: [{ source: 'last-target', url: SAUCE, projectId: 'sauce-demo' }],
    });
    assert.equal(foreign.ok, false);
    assert.match(foreign.errors.join(' '), /sauce-demo/);

    const example = validateTargetCandidates({
      projectId: 'schiwo-pakistan',
      environmentName: 'production',
      candidates: [{ source: 'example-test', url: SAUCE }],
    });
    assert.equal(example.ok, false);
    assert.match(example.errors.join(' '), /Example or demo tests/);

    const seedOnly = validateTargetCandidates({
      projectId: 'schiwo-pakistan',
      environmentName: 'production',
      candidates: [{ source: 'discovery-seed', url: SAUCE }],
    });
    assert.equal(seedOnly.ok, false);
    assert.match(seedOnly.errors.join(' '), /stale artifact/);

    const implicitLoopback = validateTargetCandidates({
      projectId: 'schiwo-pakistan',
      environmentName: 'production',
      candidates: [{ source: 'playwright-base-url', url: 'http://127.0.0.1:4173/' }],
    });
    assert.equal(implicitLoopback.ok, false);
    assert.match(implicitLoopback.errors.join(' '), /not a product target/);
  });

  it('accepts one explicit target and rejects a stale seed for a different host', () => {
    const aligned = validateTargetCandidates({
      projectId: 'schiwo-pakistan',
      environmentName: 'production',
      candidates: [
        { source: 'cli', url: SCHIWO },
        { source: 'website-env', url: 'https://www.schiwopakistan.com' },
        { source: 'discovery-seed', url: SCHIWO },
      ],
    });
    assert.equal(aligned.ok, true);
    assert.equal(aligned.policy?.allowedHosts.includes('www.schiwopakistan.com'), true);
    assert.equal(aligned.policy?.allowedHosts.includes('www.saucedemo.com'), false);

    const stale = validateTargetCandidates({
      projectId: 'schiwo-pakistan',
      environmentName: 'production',
      candidates: [
        { source: 'cli', url: SCHIWO },
        { source: 'discovery-seed', url: SAUCE },
      ],
    });
    assert.equal(stale.ok, false);
    assert.match(stale.errors.join(' '), /Stale discovery seed/);
  });

  it('checks navigations and redirects against allowed hosts and declared dependencies', () => {
    const policy = buildTargetPolicy({
      projectId: 'schiwo-pakistan',
      environmentName: 'production',
      baseUrl: SCHIWO,
      config: {
        externalDependencies: [{ id: 'cdn', host: 'cdn.schiwopakistan.com', purpose: 'static assets' }],
      },
    });
    assert.equal(evaluateNavigation('/contact', policy).allowed, true);
    assert.equal(evaluateNavigation(SAUCE, policy).allowed, false);
    assert.equal(evaluateNavigation('https://cdn.schiwopakistan.com/app.js', policy).allowed, true);
    assert.equal(evaluateNavigation('https://evil.example/phish', policy).allowed, false);
    assert.equal(evaluateNavigation('javascript:alert(1)', policy).allowed, false);
  });

  it('redacts environment secrets and refuses unauthorized destructive actions', () => {
    const text = redactReportText('login failed password=hunter2 for user:secret@schiwo');
    assert.equal(text.includes('hunter2'), false);
    assert.match(text, /\[REDACTED\]/);
    assert.throws(
      () => assertProjectActionPermitted('destructive', schiwoPolicy()),
      /not authorized/
    );
    assert.throws(
      () => assertProjectActionPermitted('form-submit', schiwoPolicy()),
      /not authorized/
    );
    assert.throws(
      () => assertProjectActionPermitted('intrusive-security', schiwoPolicy()),
      /not authorized/
    );
  });

  it('drops a different run id from this project release set', () => {
    const decision = executionBelongsToProject(
      {
        projectId: 'schiwo-pakistan',
        environmentId: 'production',
        runId: 'run-other',
        specFile: 'generated-check.spec.ts',
        title: 'home',
        targetUrl: SCHIWO,
      },
      schiwoPolicy(),
      { runId: 'run-schiwo' }
    );
    assert.equal(decision.include, false);
    assert.match(decision.reason, /run-other/);
  });
});
