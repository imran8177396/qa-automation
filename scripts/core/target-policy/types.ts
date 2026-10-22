/**
 * Configurable target policy for one project environment.
 * The base URL is the validated target for this run. Allowed hosts are not a
 * second website. Empty allowedHosts means "the base URL host only".
 */

export const TARGET_POLICY_SCHEMA = 'target-policy/v1' as const;

export const TARGET_PROFILES = ['product', 'demo', 'fixture'] as const;
export type TargetProfile = (typeof TARGET_PROFILES)[number];

export interface TargetExternalDependency {
  id: string;
  host: string;
  purpose: string;
}

export interface TargetSafetyRestrictions {
  /** Generated checks stay default-deny via authorize(); this gates explicit runners. */
  allowFormSubmit: boolean;
  allowDestructive: boolean;
  allowIntrusiveSecurity: boolean;
}

export interface TargetAuthenticationConfig {
  required: boolean;
  loginPath?: string;
  /** Env var name only. Never a secret value. */
  usernameEnv: string;
  /** Env var name only. Never a secret value. */
  passwordEnv: string;
}

export interface TargetPolicy {
  schema: typeof TARGET_POLICY_SCHEMA;
  projectId: string;
  environmentName: string;
  profile: TargetProfile;
  baseUrl: string;
  allowedHosts: string[];
  permittedProtocols: Array<'http' | 'https'>;
  permittedTestCategories: string[];
  externalDependencies: TargetExternalDependency[];
  safety: TargetSafetyRestrictions;
  authentication?: TargetAuthenticationConfig;
}

export interface TargetPolicyConfig {
  profile?: TargetProfile;
  allowedHosts?: string[];
  permittedProtocols?: Array<'http' | 'https'>;
  permittedTestCategories?: string[];
  externalDependencies?: TargetExternalDependency[];
  safety?: Partial<TargetSafetyRestrictions>;
  authentication?: Partial<TargetAuthenticationConfig>;
}
