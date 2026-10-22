import type { ClassifiedMutant, MutationClass } from './types';

export interface RawMutant {
  id?: string;
  mutatorName?: string;
  status?: string;
  statusReason?: string;
  replacement?: string;
  killedBy?: string[];
  location?: { start?: { line?: number; column?: number } };
}

export function classifyStatus(status: string | undefined): MutationClass {
  switch (status) {
    case 'Killed':
      return 'killed';
    case 'Survived':
      return 'survived';
    case 'Timeout':
      return 'timed-out';
    case 'CompileError':
      return 'invalid';
    case 'NoCoverage':
    case 'Pending':
    case 'Ignored':
      return 'not-run';
    default:
      return 'invalid';
  }
}

export function classifyMutant(file: string, raw: RawMutant, relevantTests: readonly string[]): ClassifiedMutant {
  const status = classifyStatus(raw.status);
  const line = raw.location?.start?.line;
  const tests = status === 'killed' && raw.killedBy && raw.killedBy.length > 0 ? raw.killedBy : [...relevantTests];
  const gap =
    status === 'survived'
      ? `No selected test failed for ${raw.mutatorName ?? 'mutant'} at ${file}${line ? `:${line}` : ''}. This is a test gap, not a product defect. Expected behavior was not invented.`
      : null;
  return {
    id: raw.id ?? 'unknown',
    file,
    mutator: raw.mutatorName ?? 'unknown',
    status,
    location: line ? `${file}:${line}` : file,
    tests,
    gap,
  };
}

export function scoreFromCounts(counts: Record<MutationClass, number>): {
  score: number | null;
  timeoutRate: number | null;
} {
  const decided = counts.killed + counts.survived;
  const attempted = decided + counts['timed-out'] + counts.invalid + counts['not-run'];
  return {
    score: decided === 0 ? null : Math.round((counts.killed / decided) * 1000) / 10,
    timeoutRate: attempted === 0 ? null : Math.round((counts['timed-out'] / attempted) * 1000) / 10,
  };
}

export function emptyCounts(): Record<MutationClass, number> {
  return { killed: 0, survived: 0, 'timed-out': 0, invalid: 0, 'not-run': 0 };
}

export function isDisposableSandbox(candidate: string, projectRoot: string): boolean {
  const normalized = candidate.replace(/\\/g, '/').replace(/\/+$/, '');
  const root = projectRoot.replace(/\\/g, '/').replace(/\/+$/, '');
  if (normalized === root) return false;
  return normalized.endsWith('/.stryker-tmp') && normalized.startsWith(`${root}/`);
}
