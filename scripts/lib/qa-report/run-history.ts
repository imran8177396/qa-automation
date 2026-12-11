import fs from 'fs';
import path from 'path';
import { PATHS } from '../paths';
import { loadConfig } from '../load-config';

/**
 * Per-run history for §3.8. One compact summary is written after each full qa:all run to
 * reports/history/<ISO-timestamp>.json. Files are append-only: an existing file is never rewritten, and the only
 * deletion is pruning the oldest run summaries once there are more than `history.keepRuns`.
 */

export const RUN_SUMMARY_SCHEMA = 'run-summary/v1';
export const NO_BASELINE = 'NO BASELINE';
export const DEFAULT_KEEP_RUNS = 50;
export const ROLLING_WINDOW = 5;

export interface RunSummary {
  schema: typeof RUN_SUMMARY_SCHEMA;
  executionId: string;
  startedAt: string | null;
  finishedAt: string;
  overallStatus: string;
  canonicalPassRate: number | null;
  uiExecutionPassRate: number | null;
  itemCoveragePercent: number | null;
  defects: { critical: number; high: number; medium: number; low: number };
  performance: { p50Ms: number | null; p90Ms: number | null; p95Ms: number | null };
  stages: Array<{ name: string; status: string }>;
  gitCommitSha: string | null;
}

export interface TrendRow {
  metric: string;
  current: string;
  previous: string;
  delta: string;
  /** ↑ improved, ↓ worse, → unchanged — judged per metric (a higher pass rate is good, a higher p95 is bad). */
  direction: string;
  average: string;
  deltaVsAverage: string;
  directionVsAverage: string;
}

function historyDir(): string {
  return PATHS.reports.history;
}

/** 2026-10-31T15-57-24Z — an ISO timestamp that is a legal Windows file name. */
export function runHistoryFileName(finishedAt: string): string {
  const iso = new Date(finishedAt).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return `${iso.replace(/:/g, '-')}.json`;
}

/** history.keepRuns from qa.config.json (default 50). 0 keeps every run. */
export function configuredKeepRuns(): number {
  try {
    const value = loadConfig().history?.keepRuns;
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : DEFAULT_KEEP_RUNS;
  } catch {
    return DEFAULT_KEEP_RUNS;
  }
}

function isRunSummary(value: unknown): value is RunSummary {
  return typeof value === 'object' && value !== null && (value as { schema?: unknown }).schema === RUN_SUMMARY_SCHEMA;
}

/** Run summaries, oldest first. Anything else in reports/history (older KPI files, execution folders) is ignored. */
export function listRunSummaries(dir: string = historyDir()): Array<{ file: string; summary: RunSummary }> {
  if (!fs.existsSync(dir)) return [];
  const rows: Array<{ file: string; summary: RunSummary }> = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const file = path.join(dir, entry.name);
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (isRunSummary(parsed)) rows.push({ file, summary: parsed });
    } catch {
      // A file that is not valid JSON is not a run summary.
    }
  }
  return rows.sort((a, b) => Date.parse(a.summary.finishedAt) - Date.parse(b.summary.finishedAt));
}

/** Deletes the oldest run summaries beyond `keepRuns`. Only files with the run-summary schema are ever touched. */
export function pruneRunSummaries(keepRuns: number, dir: string = historyDir()): string[] {
  if (keepRuns <= 0) return [];
  const rows = listRunSummaries(dir);
  const excess = rows.length - keepRuns;
  if (excess <= 0) return [];
  const pruned: string[] = [];
  for (const row of rows.slice(0, excess)) {
    fs.unlinkSync(row.file);
    pruned.push(row.file);
  }
  return pruned;
}

export interface WriteRunSummaryResult {
  file: string | null;
  pruned: string[];
  skippedReason?: string;
}

/**
 * Appends this run's summary. Never rewrites: a run whose executionId is already recorded is skipped, and the file
 * is created exclusively (`wx`), so an existing timestamped file can not be overwritten.
 */
export function writeRunSummary(
  summary: RunSummary,
  options: { dir?: string; keepRuns?: number } = {}
): WriteRunSummaryResult {
  const dir = options.dir ?? historyDir();
  fs.mkdirSync(dir, { recursive: true });
  if (listRunSummaries(dir).some((row) => row.summary.executionId === summary.executionId)) {
    return { file: null, pruned: [], skippedReason: `run ${summary.executionId} is already recorded` };
  }
  let file = path.join(dir, runHistoryFileName(summary.finishedAt));
  for (let suffix = 2; fs.existsSync(file); suffix += 1) {
    file = path.join(dir, runHistoryFileName(summary.finishedAt).replace(/\.json$/, `-${suffix}.json`));
  }
  fs.writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  return { file, pruned: pruneRunSummaries(options.keepRuns ?? configuredKeepRuns(), dir) };
}

// ---------------------------------------------------------------- trend

type Better = 'higher' | 'lower';

interface MetricDef {
  label: string;
  better: Better;
  value: (run: RunSummary) => number | null;
  unit?: string;
}

const METRICS: MetricDef[] = [
  { label: 'Canonical pass rate (%)', better: 'higher', value: (r) => r.canonicalPassRate },
  { label: 'UI-only execution rate (%)', better: 'higher', value: (r) => r.uiExecutionPassRate },
  { label: 'Item coverage (%)', better: 'higher', value: (r) => r.itemCoveragePercent },
  { label: 'Defects (critical)', better: 'lower', value: (r) => r.defects.critical },
  { label: 'Defects (high)', better: 'lower', value: (r) => r.defects.high },
  { label: 'Defects (medium)', better: 'lower', value: (r) => r.defects.medium },
  { label: 'Defects (low)', better: 'lower', value: (r) => r.defects.low },
  { label: 'p50 (ms)', better: 'lower', value: (r) => r.performance.p50Ms },
  { label: 'p90 (ms)', better: 'lower', value: (r) => r.performance.p90Ms },
  { label: 'p95 (ms)', better: 'lower', value: (r) => r.performance.p95Ms },
];

const NA = 'NOT_AVAILABLE';

function num(value: number | null): string {
  return value == null ? NA : String(Number(value.toFixed(1)));
}

function round(value: number): number {
  return Number(value.toFixed(1));
}

/** ↑ improved / ↓ worse / → unchanged for a numeric change, judged by which way is better for the metric. */
export function judge(diff: number, better: Better): string {
  if (diff === 0) return '→ unchanged';
  const improved = better === 'higher' ? diff > 0 : diff < 0;
  return improved ? '↑ improved' : '↓ worse';
}

function change(current: number | null, base: number | null, better: Better): { delta: string; direction: string } {
  if (current == null || base == null) return { delta: NA, direction: NA };
  const diff = round(current - base);
  return { delta: `${diff > 0 ? '+' : ''}${diff}`, direction: judge(diff, better) };
}

const STATUS_RANK: Record<string, number> = { FAIL: 0, BLOCKED: 1, PASS: 2 };

function statusRow(current: RunSummary, previous: RunSummary | null): TrendRow {
  if (!previous) {
    return { metric: 'Overall QA status', current: current.overallStatus, previous: NO_BASELINE, delta: NO_BASELINE, direction: NO_BASELINE, average: NO_BASELINE, deltaVsAverage: NO_BASELINE, directionVsAverage: NO_BASELINE };
  }
  const a = STATUS_RANK[current.overallStatus];
  const b = STATUS_RANK[previous.overallStatus];
  const same = current.overallStatus === previous.overallStatus;
  const direction = same ? '→ unchanged' : a != null && b != null ? (a > b ? '↑ improved' : '↓ worse') : 'changed';
  return {
    metric: 'Overall QA status',
    current: current.overallStatus,
    previous: previous.overallStatus,
    delta: same ? 'unchanged' : `${previous.overallStatus} → ${current.overallStatus}`,
    direction,
    average: '—',
    deltaVsAverage: '—',
    directionVsAverage: '—',
  };
}

/**
 * Trend rows against the previous run and against the mean of up to the last five earlier runs. With no earlier run
 * every comparison is NO BASELINE; the average needs at least two earlier runs. Nothing is invented.
 */
export function buildRunTrendRows(current: RunSummary, earlierRuns: RunSummary[]): TrendRow[] {
  const previous = earlierRuns.length > 0 ? earlierRuns[earlierRuns.length - 1]! : null;
  const window = earlierRuns.slice(-ROLLING_WINDOW);
  const hasAverage = window.length >= 2;
  const rows: TrendRow[] = [statusRow(current, previous)];
  for (const def of METRICS) {
    const now = def.value(current);
    if (!previous) {
      rows.push({ metric: def.label, current: num(now), previous: NO_BASELINE, delta: NO_BASELINE, direction: NO_BASELINE, average: NO_BASELINE, deltaVsAverage: NO_BASELINE, directionVsAverage: NO_BASELINE });
      continue;
    }
    const before = def.value(previous);
    const vsPrevious = change(now, before, def.better);
    const values = window.map(def.value).filter((v): v is number => v != null);
    const mean = hasAverage && values.length >= 2 ? round(values.reduce((a, b) => a + b, 0) / values.length) : null;
    const vsAverage = hasAverage ? change(now, mean, def.better) : { delta: NO_BASELINE, direction: NO_BASELINE };
    rows.push({
      metric: def.label,
      current: num(now),
      previous: num(before),
      delta: vsPrevious.delta,
      direction: vsPrevious.direction,
      average: hasAverage ? num(mean) : NO_BASELINE,
      deltaVsAverage: vsAverage.delta,
      directionVsAverage: vsAverage.direction,
    });
  }
  return rows;
}

export function trendNote(earlierRuns: RunSummary[]): string {
  if (earlierRuns.length === 0) return NO_BASELINE;
  const previous = earlierRuns[earlierRuns.length - 1]!;
  const window = Math.min(ROLLING_WINDOW, earlierRuns.length);
  const average =
    window >= 2
      ? `the average of the last ${window} earlier runs`
      : 'a 5-run average (needs at least 2 earlier runs — NO BASELINE until then)';
  return `Compared to the previous run (${previous.finishedAt}, ${previous.executionId}) and ${average}, from reports/history. ↑ improved, ↓ worse.`;
}
