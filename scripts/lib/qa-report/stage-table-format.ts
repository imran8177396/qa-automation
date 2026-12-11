/** Stage duration for the report: "850ms", "12.4s", "56m 48s", "1h 05m". Never decimal minutes or hours. */
export function formatStageDuration(ms: number | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return 'NOT_AVAILABLE';
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const totalSeconds = Math.round(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

/** Heading for the stage table, counted from the stages the run really recorded. */
export function stageTableHeading(stageCount: number): string {
  return stageCount === 1 ? 'The pipeline stage' : `All ${stageCount} pipeline stages`;
}
