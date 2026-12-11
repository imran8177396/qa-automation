export const SESSION_LIFECYCLE_SCENARIO_IDS = [
  'SUCCESSFUL_LOGIN',
  'AUTHENTICATED_NAVIGATION',
  'SESSION_PERSISTENCE',
  'PROTECTED_PAGE_ACCESS',
  'LOGOUT',
  'POST_LOGOUT_PROTECTED_ACCESS',
  'SESSION_EXPIRATION',
  'INVALID_SESSION',
  'RE_AUTHENTICATION',
] as const;

export type SessionLifecycleScenarioId = (typeof SESSION_LIFECYCLE_SCENARIO_IDS)[number];

export const SESSION_LIFECYCLE_STATUSES = [
  'PASS',
  'FAIL',
  'NOT_TESTED',
  'BLOCKED',
  'NOT_APPLICABLE',
] as const;

export type SessionLifecycleStatus = (typeof SESSION_LIFECYCLE_STATUSES)[number];

export interface SessionLifecycleScenarioResult {
  id: SessionLifecycleScenarioId;
  label: string;
  status: SessionLifecycleStatus;
  reason: string;
  url?: string;
  finalUrl?: string;
  timestamp: string;
}

export interface SessionLifecycleReport {
  generatedAt: string;
  seedUrl: string | null;
  baseURL: string | null;
  executionId: string;
  safeLogoutExecuted: boolean;
  scenarios: SessionLifecycleScenarioResult[];
  passCount: number;
  failCount: number;
  notTestedCount: number;
}

export const SESSION_LIFECYCLE_LABELS: Record<SessionLifecycleScenarioId, string> = {
  SUCCESSFUL_LOGIN: 'Successful login',
  AUTHENTICATED_NAVIGATION: 'Authenticated navigation',
  SESSION_PERSISTENCE: 'Session persistence',
  PROTECTED_PAGE_ACCESS: 'Protected page access',
  LOGOUT: 'Logout',
  POST_LOGOUT_PROTECTED_ACCESS: 'Post-logout protected page access',
  SESSION_EXPIRATION: 'Session expiration',
  INVALID_SESSION: 'Invalid session',
  RE_AUTHENTICATION: 'Re-authentication',
};
