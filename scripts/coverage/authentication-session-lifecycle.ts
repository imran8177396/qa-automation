import type { SessionLifecycleReport, SessionLifecycleScenarioId } from '../auth/session-lifecycle-types';
import type {
  AuthenticationCoverageCheckpoint,
  AuthenticationCoverageStatus,
} from './authentication-coverage-types';

function mapLifecycleStatus(status: string): AuthenticationCoverageStatus {
  switch (status) {
    case 'PASS':
      return 'PASS';
    case 'FAIL':
      return 'FAIL';
    case 'NOT_TESTED':
      return 'UNTESTED';
    case 'BLOCKED':
      return 'BLOCKED';
    case 'NOT_APPLICABLE':
      return 'NOT_APPLICABLE';
    default:
      return 'UNKNOWN';
  }
}

function patchCheckpoint(
  checkpoints: AuthenticationCoverageCheckpoint[],
  checkpointId: AuthenticationCoverageCheckpoint['id'],
  scenarioId: SessionLifecycleScenarioId,
  lifecycle: SessionLifecycleReport
): void {
  const scenario = lifecycle.scenarios.find((row) => row.id === scenarioId);
  const cp = checkpoints.find((row) => row.id === checkpointId);
  if (!scenario || !cp) return;
  cp.status = mapLifecycleStatus(scenario.status);
  cp.reason = scenario.reason;
}

export function applySessionLifecycleToCheckpoints(
  checkpoints: AuthenticationCoverageCheckpoint[],
  lifecycle: SessionLifecycleReport | null
): AuthenticationCoverageCheckpoint[] {
  if (!lifecycle) return checkpoints;
  patchCheckpoint(checkpoints, 'LOGIN_SUCCESS', 'SUCCESSFUL_LOGIN', lifecycle);
  patchCheckpoint(checkpoints, 'LOGIN_ACTION', 'SUCCESSFUL_LOGIN', lifecycle);
  patchCheckpoint(checkpoints, 'SESSION_VALIDATION', 'SESSION_PERSISTENCE', lifecycle);
  patchCheckpoint(checkpoints, 'SESSION_EXPIRATION', 'SESSION_EXPIRATION', lifecycle);
  patchCheckpoint(checkpoints, 'LOGOUT', 'LOGOUT', lifecycle);

  const postLogout = lifecycle.scenarios.find((row) => row.id === 'POST_LOGOUT_PROTECTED_ACCESS');
  const sessionCp = checkpoints.find((row) => row.id === 'SESSION_VALIDATION');
  if (postLogout && sessionCp && postLogout.status === 'FAIL') {
    sessionCp.status = 'FAIL';
    sessionCp.reason = postLogout.reason;
  }

  const invalid = lifecycle.scenarios.find((row) => row.id === 'INVALID_SESSION');
  if (invalid && sessionCp && invalid.status === 'FAIL') {
    sessionCp.status = 'FAIL';
    sessionCp.reason = invalid.reason;
  }

  return checkpoints;
}

export function sessionLifecycleHeadline(lifecycle: SessionLifecycleReport | null): string | null {
  if (!lifecycle) return null;
  return `Session lifecycle: ${lifecycle.passCount} PASS, ${lifecycle.failCount} FAIL, ${lifecycle.notTestedCount} NOT_TESTED (logout safe=${lifecycle.safeLogoutExecuted}).`;
}
