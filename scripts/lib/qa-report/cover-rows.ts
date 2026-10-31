import { execFileSync } from 'node:child_process';
import { PATHS } from '../paths';
import { NOT_AVAILABLE } from '../suite-origin';
import type { ReportRevision } from './ensure-report-config';

interface CoverMeta {
  applicationName: string;
  executionId: string;
  testingPhase: string;
  environment: string;
  reportVersion: string;
  executionDate: string;
  timezone: string;
  preparedBy: string;
  reviewedBy: string;
  approvalDate: string;
  distribution: string;
  confidentiality: string;
  overallStatus: string;
}

/**
 * Cover attribute rows. Approval date, Distribution and Confidentiality come only from qa.config.json
 * report.signOff; when none is configured the row is omitted rather than printed as NOT_AVAILABLE.
 */
export function coverAttributeRows(meta: CoverMeta): string[][] {
  const optional = (label: string, value: string): string[][] => (value.trim() ? [[label, value]] : []);
  return [
    ['Application', meta.applicationName],
    ['Execution ID', meta.executionId],
    ['Testing Phase', meta.testingPhase],
    ['Environment', meta.environment],
    ['Report Version', meta.reportVersion],
    ['Execution Date', meta.executionDate],
    ['Report timezone', meta.timezone],
    ['Prepared By', meta.preparedBy],
    ['Reviewed By', meta.reviewedBy],
    ...optional('Approval date', meta.approvalDate),
    ...optional('Distribution', meta.distribution),
    ...optional('Confidentiality', meta.confidentiality),
    ['Overall QA Status', meta.overallStatus],
  ];
}

export const PENDING_REVIEW_COVER_NOTE = 'Pending reviewer sign-off — this report has not been approved yet.';

function gitOutput(args: string[]): string | null {
  try {
    const out = execFileSync('git', args, { cwd: PATHS.root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return out || null;
  } catch {
    return null;
  }
}

/** The report generator whose last commit dates the version-history entry. */
export const GENERATOR_FILE = 'scripts/lib/qa-report/enterprise-model.ts';

export interface GitCommitInfo {
  date: string | null;
  author: string | null;
}

export function generatorCommitInfo(read: (args: string[]) => string | null = gitOutput): GitCommitInfo {
  return {
    date: read(['log', '-1', '--format=%aI', '--', GENERATOR_FILE]),
    author: read(['log', '-1', '--format=%an', '--', GENERATOR_FILE]),
  };
}

/**
 * Fills a version-history Date/Author that qa.config.json left as NOT_AVAILABLE from the last commit of the
 * generator file. Values git cannot supply stay as an em dash — nothing is invented.
 */
export function resolveRevisionHistory(
  rows: ReportRevision[],
  info: GitCommitInfo = generatorCommitInfo()
): ReportRevision[] {
  const missing = (value: string) => !value.trim() || value === NOT_AVAILABLE;
  return rows.map((row) => ({
    ...row,
    date: missing(row.date) ? (info.date ?? '—') : row.date,
    author: missing(row.author) ? (info.author ?? '—') : row.author,
  }));
}
