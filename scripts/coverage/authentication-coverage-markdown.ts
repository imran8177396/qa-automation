import type { AuthenticationCoverageReport } from './authentication-coverage-types';

function table(headers: string[], rows: Array<Array<string | number>>): string {
  const head = `| ${headers.join(' | ')} |`;
  const sep = `| ${headers.map(() => '---').join(' | ')} |`;
  const body = rows.map((row) => `| ${row.join(' | ')} |`).join('\n');
  return `${head}\n${sep}\n${body}`;
}

export function renderAuthenticationCoverageSection(report: AuthenticationCoverageReport | undefined): string {
  if (!report) {
    return [
      '## Authentication coverage',
      '',
      'Authentication orchestration artifact was not found. Run discovery (with auth when required) before expecting authentication coverage rows.',
      '',
    ].join('\n');
  }

  const lines = [
    '## Authentication coverage',
    '',
    'Authentication checkpoints use PASS / FAIL / BLOCKED / SKIPPED_WITH_REASON / NOT_APPLICABLE / UNTESTED / UNKNOWN.',
    'BLOCKED and UNKNOWN are never counted as PASS. Item coverage percentages elsewhere are unchanged.',
    '',
    `- Authentication required: ${report.authenticationRequired ? 'yes' : 'no'}`,
    `- Residual auth gaps: ${report.hasResidualGaps ? 'yes — do not claim 100% authentication coverage' : 'no'}`,
    `- Complete authentication coverage claim: ${report.claimsCompleteAuthenticationCoverage ? 'yes' : 'no (honest default)'}`,
    '',
    '### Headline',
    '',
    table(
      ['Check', 'Status', 'Detail'],
      report.headline.map((row) => [row.label, row.status, row.detail ?? ''])
    ),
    '',
    '### Protected routes',
    '',
    table(
      ['Discovered', 'Tested', 'Passed', 'Failed', 'Blocked', 'Unknown', 'Untested'],
      [
        [
          report.protectedRoutes.discovered,
          report.protectedRoutes.tested,
          report.protectedRoutes.passed,
          report.protectedRoutes.failed,
          report.protectedRoutes.blocked,
          report.protectedRoutes.unknown,
          report.protectedRoutes.untested,
        ],
      ]
    ),
    '',
    '### Protected UI',
    '',
    table(
      ['Discovered', 'Tested', 'Passed', 'Failed', 'Blocked', 'Unknown', 'Untested'],
      [
        [
          report.protectedUi.discovered,
          report.protectedUi.tested,
          report.protectedUi.passed,
          report.protectedUi.failed,
          report.protectedUi.blocked,
          report.protectedUi.unknown,
          report.protectedUi.untested,
        ],
      ]
    ),
    '',
    '### Category checkpoints',
    '',
    table(
      ['Category', 'Status', 'Reason'],
      report.checkpoints.map((row) => [row.label, row.status, row.reason.replace(/\|/g, '\\|')])
    ),
    '',
  ];

  return lines.join('\n');
}
