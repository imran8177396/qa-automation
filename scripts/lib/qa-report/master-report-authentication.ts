import { redactSecrets } from '../../core/safety-policy';
import type { AuthenticationCoverageReport } from '../../coverage/authentication-coverage-types';
import type { DiscoveryResult } from '../../discovery/types';
import type { AuthenticationOrchestrationRecord } from '../../orchestrator/authentication-integration';
import { NOT_AVAILABLE } from '../suite-origin';
import type { MasterSubsection } from './master-report-model';

export interface AuthenticationSectionBody {
  status: string;
  dataAvailable: boolean;
  unavailableReason: string;
  summaryText: string;
  paragraphs: string[];
  fields: Array<{ label: string; value: string }>;
  tables: MasterSubsection['tables'];
  lists: string[];
  limitations: string[];
  evidence: Array<{ kind: string; label: string; path: string; available: boolean }>;
  subsections: MasterSubsection[];
}

function asText(value: unknown, fallback = NOT_AVAILABLE): string {
  if (value === null || value === undefined || value === '') return fallback;
  return sanitizeReportText(String(value));
}

function asCount(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (value === null || value === undefined) return NOT_AVAILABLE;
  return sanitizeReportText(String(value));
}

export function sanitizeReportText(text: string): string {
  return String(redactSecrets(text));
}

function yesNo(required: boolean | undefined): string {
  if (required === undefined) return NOT_AVAILABLE;
  return required ? 'YES' : 'NO';
}

function credentialProviderLabel(source: AuthenticationOrchestrationRecord['credentialsSource'] | undefined): string {
  switch (source) {
    case 'env':
      return 'Environment variables (values not recorded in reports)';
    case 'interactive':
      return 'Interactive prompt (values not recorded in reports)';
    case 'none':
      return 'Not available for this run';
    default:
      return NOT_AVAILABLE;
  }
}

function authenticationStatusLabel(input: {
  orchestration: AuthenticationOrchestrationRecord | null;
  authRequired: boolean;
}): string {
  const { orchestration, authRequired } = input;
  if (!authRequired) return 'NOT_REQUIRED';
  if (!orchestration) return 'UNKNOWN';
  if (orchestration.loginSucceeded && orchestration.protectedTesting.status === 'ENABLED') {
    return 'AUTHENTICATED';
  }
  if (
    orchestration.manualAuthenticationRequired ||
    orchestration.caseId === 'MFA_REQUIRED' ||
    orchestration.caseId === 'CAPTCHA_REQUIRED' ||
    orchestration.caseId === 'MANUAL_AUTHENTICATION_REQUIRED'
  ) {
    return 'BLOCKED';
  }
  if (orchestration.protectedTesting.status === 'BLOCKED') return 'BLOCKED';
  if (orchestration.loginAttempted && !orchestration.loginSucceeded) return 'LOGIN_FAILED';
  return asText(orchestration.verificationStatus, 'UNKNOWN');
}

function loginVerificationLabel(input: {
  orchestration: AuthenticationOrchestrationRecord | null;
  authRequired: boolean;
}): string {
  const { orchestration, authRequired } = input;
  if (!authRequired) return 'NOT_APPLICABLE';
  if (!orchestration) return NOT_AVAILABLE;
  const status = orchestration.verificationStatus;
  if (status === 'AUTHENTICATED' || orchestration.loginSucceeded) return 'PASS';
  if (status === 'FAILED' || (orchestration.loginAttempted && !orchestration.loginSucceeded)) {
    return orchestration.protectedTesting.status === 'BLOCKED' ? 'BLOCKED' : 'FAIL';
  }
  if (status === 'BLOCKED' || orchestration.protectedTesting.status === 'BLOCKED') return 'BLOCKED';
  if (status === 'NOT_REQUIRED') return 'NOT_APPLICABLE';
  return NOT_AVAILABLE;
}

function checkpointStatus(
  report: AuthenticationCoverageReport | null,
  id: string
): { status: string; reason: string } {
  const row = report?.checkpoints.find((cp) => cp.id === id);
  if (!row) return { status: NOT_AVAILABLE, reason: 'No authentication coverage artifact for this checkpoint.' };
  return { status: row.status, reason: sanitizeReportText(row.reason) };
}

function subsection(
  id: string,
  title: string,
  status: string,
  fields: MasterSubsection['fields'],
  paragraphs: string[] = [],
  tables: MasterSubsection['tables'] = [],
  lists: string[] = []
): MasterSubsection {
  return { id, title, status, fields, paragraphs, tables, lists };
}

function deriveSectionStatus(input: {
  authRequired: boolean;
  orchestration: AuthenticationOrchestrationRecord | null;
  authCoverage: AuthenticationCoverageReport | null;
}): string {
  if (!input.authRequired) return 'NOT_APPLICABLE';
  const routes = input.authCoverage?.protectedRoutes;
  if (routes && routes.failed > 0) return 'FAIL';
  if (input.orchestration?.loginSucceeded && input.authCoverage && !input.authCoverage.hasResidualGaps) {
    return 'PASS';
  }
  if (
    input.orchestration?.protectedTesting.status === 'BLOCKED' ||
    input.orchestration?.protectedTesting.status === 'MANUAL_ACTION_REQUIRED'
  ) {
    return 'BLOCKED';
  }
  if (input.orchestration?.loginAttempted && !input.orchestration.loginSucceeded) return 'BLOCKED';
  return 'RECORDED';
}

export function buildAuthenticationSectionBody(input: {
  orchestration: AuthenticationOrchestrationRecord | null;
  authCoverage: AuthenticationCoverageReport | null;
  discovery: DiscoveryResult | null;
  executionId: string;
}): AuthenticationSectionBody | null {
  const { orchestration, authCoverage, discovery, executionId } = input;
  const auth = discovery?.auth;
  const authRequired =
    authCoverage?.authenticationRequired ??
    orchestration?.authenticationRequired ??
    Boolean(discovery?.authenticationDiscovery?.length || auth?.attempted);

  const dataAvailable = Boolean(
    orchestration || authCoverage || discovery?.auth || discovery?.authenticationDiscovery?.length
  );
  if (!dataAvailable) return null;

  const routes = authCoverage?.protectedRoutes;
  const authStatus = authenticationStatusLabel({ orchestration, authRequired });
  const loginVerification = loginVerificationLabel({ orchestration, authRequired });

  const loginPages =
    discovery?.authenticationDiscovery?.filter((row) => row.pageType === 'LOGIN_PAGE') ?? [];
  const loginPageUrl = sanitizeReportText(
    auth?.loginPageUrl ?? loginPages[0]?.url ?? orchestration?.seedUrl ?? NOT_AVAILABLE
  );
  const afterUrl = sanitizeReportText(auth?.afterUrl ?? NOT_AVAILABLE);

  const detection = checkpointStatus(authCoverage, 'AUTHENTICATION_DETECTION');
  const sessionValidation = checkpointStatus(authCoverage, 'SESSION_VALIDATION');
  const sessionExpiration = checkpointStatus(authCoverage, 'SESSION_EXPIRATION');
  const mfa = checkpointStatus(authCoverage, 'MFA_HANDLING');
  const captcha = checkpointStatus(authCoverage, 'CAPTCHA_HANDLING');

  const summaryText = [
    `Authentication Required: ${yesNo(authRequired)}.`,
    `Authentication Status: ${authStatus}.`,
    `Login Verification: ${loginVerification}.`,
    routes
      ? `Authenticated routes — Discovered: ${asCount(routes.discovered)}, Tested: ${asCount(routes.tested)}, Passed: ${asCount(routes.passed)}, Failed: ${asCount(routes.failed)}, Blocked: ${asCount(routes.blocked)}.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  const failureRows: string[][] = [];
  if (orchestration?.loginAttempted && !orchestration.loginSucceeded) {
    failureRows.push([
      'Login',
      'BLOCKED',
      sanitizeReportText(orchestration.authReason ?? orchestration.protectedTesting.reason),
    ]);
  }
  for (const cp of authCoverage?.checkpoints ?? []) {
    if (cp.status === 'FAIL' || cp.status === 'BLOCKED') {
      failureRows.push([cp.label, cp.status, sanitizeReportText(cp.reason)]);
    }
  }

  const subsections: MasterSubsection[] = [
    subsection('authentication-required', 'Authentication Required', authRequired ? 'RECORDED' : 'NOT_APPLICABLE', [
      { label: 'Authentication Required', value: yesNo(authRequired) },
      { label: 'Orchestration case', value: asText(orchestration?.caseLabel) },
    ]),
    subsection('authentication-detection', 'Authentication Detection', detection.status, [
      { label: 'Detection status', value: detection.status },
      { label: 'Detail', value: detection.reason },
      {
        label: 'Discovery auth rows',
        value: asCount(discovery?.authenticationDiscovery?.length ?? 0),
      },
    ]),
    subsection('login-page', 'Login Page', loginPageUrl !== NOT_AVAILABLE ? 'RECORDED' : 'UNKNOWN', [
      { label: 'Login page URL', value: loginPageUrl },
      { label: 'Post-login URL (sanitized)', value: afterUrl },
      { label: 'LOGIN_PAGE rows', value: asCount(loginPages.length) },
    ]),
    subsection('credential-provider', 'Credential Provider', asText(orchestration?.credentialsSource, 'UNKNOWN'), [
      { label: 'Provider', value: credentialProviderLabel(orchestration?.credentialsSource) },
      { label: 'Login attempted', value: orchestration?.loginAttempted ? 'YES' : 'NO' },
    ]),
    subsection('authentication-status', 'Authentication Status', authStatus, [
      { label: 'Authentication Status', value: authStatus },
      { label: 'Protected testing', value: asText(orchestration?.protectedTesting.status) },
      { label: 'Protected testing reason', value: sanitizeReportText(orchestration?.protectedTesting.reason ?? '') },
    ]),
    subsection('login-verification', 'Login Verification', loginVerification, [
      { label: 'Login Verification', value: loginVerification },
      { label: 'Verification status (artifact)', value: asText(orchestration?.verificationStatus) },
      { label: 'Login succeeded flag', value: orchestration?.loginSucceeded ? 'YES' : 'NO' },
    ]),
    subsection('session-validation', 'Session Validation', sessionValidation.status, [
      { label: 'Session validation', value: sessionValidation.status },
      { label: 'Detail', value: sessionValidation.reason },
    ]),
    subsection('authenticated-routes-discovered', 'Authenticated Routes Discovered', asText(routes?.discovered, '0'), [
      { label: 'Discovered', value: asCount(routes?.discovered ?? 0) },
    ]),
    subsection('authenticated-routes-tested', 'Authenticated Routes Tested', asText(routes?.tested, '0'), [
      { label: 'Tested', value: asCount(routes?.tested ?? 0) },
    ]),
    subsection('authenticated-routes-passed', 'Authenticated Routes Passed', asText(routes?.passed, '0'), [
      { label: 'Passed', value: asCount(routes?.passed ?? 0) },
    ]),
    subsection('authenticated-routes-failed', 'Authenticated Routes Failed', asText(routes?.failed, '0'), [
      { label: 'Failed', value: asCount(routes?.failed ?? 0) },
    ]),
    subsection('authenticated-routes-blocked', 'Authenticated Routes Blocked', asText(routes?.blocked, '0'), [
      { label: 'Blocked', value: asCount(routes?.blocked ?? 0) },
    ]),
    subsection('session-expiration', 'Session Expiration', sessionExpiration.status, [
      { label: 'Session expiration handling', value: sessionExpiration.status },
      { label: 'Detail', value: sessionExpiration.reason },
    ]),
    subsection('re-authentication', 'Re-authentication', orchestration?.reauthenticateOnExpire ? 'POLICY_ON' : 'POLICY_OFF', [
      {
        label: 'Re-authenticate on expire',
        value: orchestration?.reauthenticateOnExpire ? 'YES (policy)' : 'NO (policy)',
      },
      { label: 'Public testing continues', value: 'YES' },
    ]),
    subsection('mfa', 'MFA', mfa.status, [
      { label: 'MFA handling', value: mfa.status },
      { label: 'Detail', value: mfa.reason },
      {
        label: 'Manual gate kind',
        value: asText(orchestration?.manualGateKind ?? (orchestration?.caseId === 'MFA_REQUIRED' ? 'MFA' : '—')),
      },
    ]),
    subsection('captcha', 'CAPTCHA', captcha.status, [
      { label: 'CAPTCHA handling', value: captcha.status },
      { label: 'Detail', value: captcha.reason },
      {
        label: 'Manual gate kind',
        value: asText(orchestration?.manualGateKind ?? (orchestration?.caseId === 'CAPTCHA_REQUIRED' ? 'CAPTCHA' : '—')),
      },
    ]),
    subsection(
      'authentication-failures',
      'Authentication Failures',
      failureRows.length ? 'RECORDED' : 'NONE',
      [{ label: 'Failure count', value: String(failureRows.length) }],
      [
        'Login and protected-route gaps are classified BLOCKED where authentication could not be established — not as undocumented product PASS.',
      ],
      [
        {
          caption: 'Authentication failure and gap records (sanitized)',
          headers: ['Area', 'Status', 'Detail'],
          rows: failureRows,
          emptyReason: 'No authentication failures or BLOCKED gaps were recorded.',
        },
      ]
    ),
    subsection(
      'authentication-coverage',
      'Authentication Coverage',
      authCoverage?.hasResidualGaps ? 'INCOMPLETE' : authRequired ? 'RECORDED' : 'NOT_APPLICABLE',
      [
        { label: 'Residual authentication gaps', value: authCoverage?.hasResidualGaps ? 'YES' : 'NO' },
        { label: 'Complete coverage claim', value: 'false (framework policy)' },
        { label: 'Session lifecycle PASS', value: asCount(authCoverage?.sessionLifecycleSummary?.passCount) },
        { label: 'Session lifecycle FAIL', value: asCount(authCoverage?.sessionLifecycleSummary?.failCount) },
        { label: 'Session lifecycle NOT_TESTED', value: asCount(authCoverage?.sessionLifecycleSummary?.notTestedCount) },
        { label: 'Execution ID', value: asText(executionId) },
        { label: 'Generated at', value: asText(authCoverage?.generatedAt ?? orchestration?.generatedAt) },
      ],
      [],
      [
        {
          caption: 'Session lifecycle scenarios',
          headers: ['Scenario', 'Status', 'Reason'],
          rows: (authCoverage?.sessionLifecycle ?? []).map((row) => [
            row.label,
            row.status,
            sanitizeReportText(row.reason),
          ]),
          emptyReason: 'No product session lifecycle artifact. The fixture self-check does not count as authentication evidence for this target.',
        },
        {
          caption: 'Authentication coverage checkpoints',
          headers: ['Checkpoint', 'Status', 'Reason'],
          rows: (authCoverage?.checkpoints ?? []).map((row) => [
            row.label,
            row.status,
            sanitizeReportText(row.reason),
          ]),
          emptyReason: 'authentication-coverage.json did not include checkpoint rows.',
        },
      ],
      (authCoverage?.headline ?? []).map((row) => `${row.label}: ${row.status}${row.detail ? ` (${row.detail})` : ''}`)
    ),
  ];

  return {
    status: deriveSectionStatus({ authRequired, orchestration, authCoverage }),
    dataAvailable: true,
    unavailableReason: '',
    summaryText,
    paragraphs: [
      orchestration?.caseLabel ? sanitizeReportText(orchestration.caseLabel) : '',
      authCoverage?.hasResidualGaps
        ? 'Residual authentication gaps were recorded — see Authentication Coverage. Overall item coverage may be marked incomplete when protected routes remain untested or BLOCKED.'
        : '',
    ].filter(Boolean),
    fields: [
      { label: 'Authentication Required', value: yesNo(authRequired) },
      { label: 'Authentication Status', value: authStatus },
      { label: 'Login Verification', value: loginVerification },
      { label: 'Discovered (protected routes)', value: asCount(routes?.discovered) },
      { label: 'Tested', value: asCount(routes?.tested) },
      { label: 'Passed', value: asCount(routes?.passed) },
      { label: 'Failed', value: asCount(routes?.failed) },
      { label: 'Blocked', value: asCount(routes?.blocked) },
      { label: 'Execution ID', value: asText(executionId) },
    ],
    tables: [],
    lists: [],
    limitations: [
      'Reports never include passwords, tokens, cookie values, authorization headers, or session storage contents.',
      'Usernames and emails in free-text evidence are redacted where detected.',
    ],
    evidence: [],
    subsections,
  };
}
