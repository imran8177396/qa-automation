import type { TargetPolicy } from './types';

/**
 * Site-specific POM specs written for the public Sauce Demo (Swag Labs) login.
 * They are not product coverage for an unrelated site such as SchiwoPakistan.
 * They run only when the active policy profile is `demo` and the demo host is allowed.
 */
export const SAUCE_DEMO_HOST = 'www.saucedemo.com';

export const DEMO_POM_SPEC_FILES = ['home.spec.ts', 'login-fields.spec.ts'] as const;

/**
 * Local fixture self-check. It starts its own loopback server and must not
 * overwrite product `reports/auth/session-lifecycle.json`.
 */
export const FIXTURE_SESSION_SPEC = 'session-lifecycle.spec.ts';

export function specBaseName(file: string | null | undefined): string {
  const value = String(file ?? '').replace(/\\/g, '/');
  const parts = value.split('/');
  return parts[parts.length - 1] ?? '';
}

export function isDemoPomSpec(file: string | null | undefined): boolean {
  const base = specBaseName(file);
  return (DEMO_POM_SPEC_FILES as readonly string[]).includes(base);
}

export function isFixtureSessionSpec(file: string | null | undefined): boolean {
  return specBaseName(file) === FIXTURE_SESSION_SPEC;
}

export function demoPomSpecsEnabled(policy: TargetPolicy): boolean {
  return policy.profile === 'demo' && policy.allowedHosts.includes(SAUCE_DEMO_HOST);
}

export function fixtureSessionSpecEnabled(policy: TargetPolicy): boolean {
  return policy.profile === 'fixture';
}
