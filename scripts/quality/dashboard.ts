/**
 * Quality trend points are comparable only when the metric id, definition,
 * and scope match. A generated-but-unexecuted count is not coverage.
 */

export interface TrendPoint {
  runId: string;
  metricId: string;
  definition: string;
  scope: string;
  denominator: number | null;
  percent: number | null;
  count: number | null;
}

export interface TrendComparison {
  comparable: boolean;
  reason: string;
  delta: number | null;
}

export function compareTrend(current: TrendPoint, previous: TrendPoint | null): TrendComparison {
  if (!previous) {
    return { comparable: false, reason: 'No previous run with this metric.', delta: null };
  }
  if (current.metricId !== previous.metricId || current.definition !== previous.definition || current.scope !== previous.scope) {
    return {
      comparable: false,
      reason: 'Scope, definition, or metric id differs. The runs were not compared.',
      delta: null,
    };
  }
  if (current.percent == null || previous.percent == null) {
    return { comparable: false, reason: 'A denominator was zero or the metric was not measured.', delta: null };
  }
  return {
    comparable: true,
    reason: `${current.definition} (${current.scope})`,
    delta: Math.round((current.percent - previous.percent) * 10) / 10,
  };
}

export interface DashboardRun {
  runId: string;
  generatedCount: number;
  executedGenerated: number;
  points: TrendPoint[];
}

export function generatedTestsAreUnexecuted(generated: number, executed: number): { status: 'UNEXECUTED' | 'EXECUTED'; reason: string } {
  if (generated > 0 && executed === 0) {
    return { status: 'UNEXECUTED', reason: 'Generated tests have not run. They are not passes and they are not coverage.' };
  }
  if (generated === 0) {
    return { status: 'UNEXECUTED', reason: 'No generated tests were recorded.' };
  }
  return { status: 'EXECUTED', reason: `${executed} of ${generated} generated tests have an execution record.` };
}

export function renderDashboard(runs: DashboardRun[]): {
  comparablePairs: Array<{ metricId: string; comparison: TrendComparison }>;
  generated: ReturnType<typeof generatedTestsAreUnexecuted>;
} {
  const latest = runs[runs.length - 1];
  const previous = runs.length > 1 ? runs[runs.length - 2] : null;
  const comparablePairs = (latest?.points ?? []).map((point) => ({
    metricId: point.metricId,
    comparison: compareTrend(point, previous?.points.find((row) => row.metricId === point.metricId) ?? null),
  }));
  return {
    comparablePairs,
    generated: generatedTestsAreUnexecuted(latest?.generatedCount ?? 0, latest?.executedGenerated ?? 0),
  };
}
