import type { FindingsCatalog } from './findings-catalog';
import type { ReleaseDecision, RunMetrics } from '../metrics/types';

export interface ExecutiveReport {
  title: 'EXECUTIVE QA REPORT';
  projectId: string;
  runId: string;
  releaseDecision: ReleaseDecision['status'] | 'NOT_AVAILABLE';
  releaseReasons: string[];
  outcomeCounts: Record<string, number>;
  metrics: Array<{ id: string; display: string }>;
  criticalFindings: Array<{ findingId: string; module: string; status: string; url: string }>;
  limitations: string[];
  missingModules: string[];
  recommendedActions: string[];
  findingIds: string[];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildExecutiveReport(input: {
  catalog: FindingsCatalog;
  metrics: RunMetrics | null;
  metricDisplays?: Array<{ id: string; display: string }>;
  missingModules?: string[];
  limitations?: string[];
}): ExecutiveReport {
  const decision = input.metrics?.releaseDecision;
  const critical = input.catalog.findings.filter(
    (row) => row.status === 'FAILED_PRODUCT' && (row.severity === 'critical' || row.severity === 'high' || row.severity === 'unclassified')
  );
  const actions = critical.slice(0, 5).map((row) => `Review ${row.findingId} (${row.module}, ${row.url}).`);
  if (input.catalog.source === 'not_present') {
    actions.push('Canonical findings were not present. Do not treat this executive summary as a product pass.');
  }
  return {
    title: 'EXECUTIVE QA REPORT',
    projectId: input.catalog.projectId,
    runId: input.catalog.runId,
    releaseDecision: decision?.status ?? 'NOT_AVAILABLE',
    releaseReasons: decision?.reasons ?? ['Release decision was not recorded for this run.'],
    outcomeCounts: input.metrics
      ? { ...input.metrics.categories }
      : { ...input.catalog.summary.byStatus },
    metrics: input.metrics
      ? [
          input.metrics.productPassRate,
          input.metrics.productExecutionCoverage,
          input.metrics.requirementCoverage,
          input.metrics.environmentFailureRate,
          input.metrics.flakyTestRate,
        ].map((row) => ({ id: row.id, display: row.display }))
      : (input.metricDisplays ?? []),
    criticalFindings: critical.map((row) => ({
      findingId: row.findingId,
      module: row.module,
      status: row.status,
      url: row.url,
    })),
    limitations: input.limitations ?? [input.catalog.reason],
    missingModules: input.missingModules ?? [],
    recommendedActions: actions.length > 0 ? actions : ['No critical product findings were recorded in the canonical catalog.'],
    findingIds: input.catalog.findings.map((row) => row.findingId),
  };
}

export function renderExecutiveReportHtml(report: ExecutiveReport): string {
  const counts = Object.entries(report.outcomeCounts)
    .map(([status, count]) => `<li>${escapeHtml(status)}: ${count}</li>`)
    .join('');
  const metrics = report.metrics.map((row) => `<li>${escapeHtml(row.id)}: ${escapeHtml(row.display)}</li>`).join('');
  const findings = report.criticalFindings
    .map(
      (row) =>
        `<li><a href="MASTER-QA-REPORT.html#${escapeHtml(row.findingId)}">${escapeHtml(row.findingId)}</a> ${escapeHtml(row.module)} ${escapeHtml(row.status)} ${escapeHtml(row.url)}</li>`
    )
    .join('');
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>${escapeHtml(report.title)}</title></head>
<body>
  <h1>${escapeHtml(report.title)}</h1>
  <p>Project ${escapeHtml(report.projectId)} · Run ${escapeHtml(report.runId)}</p>
  <h2>Release decision</h2>
  <p>${escapeHtml(report.releaseDecision)}</p>
  <ul>${report.releaseReasons.map((row) => `<li>${escapeHtml(row)}</li>`).join('')}</ul>
  <h2>Test outcomes</h2>
  <ul>${counts || '<li>NOT_AVAILABLE</li>'}</ul>
  <h2>Coverage metrics</h2>
  <ul>${metrics || '<li>NOT_MEASURED</li>'}</ul>
  <h2>Critical findings</h2>
  <ul>${findings || '<li>No critical product findings were recorded.</li>'}</ul>
  <h2>Limitations</h2>
  <ul>${report.limitations.map((row) => `<li>${escapeHtml(row)}</li>`).join('')}</ul>
  <h2>Missing required modules</h2>
  <ul>${report.missingModules.length ? report.missingModules.map((row) => `<li>${escapeHtml(row)}</li>`).join('') : '<li>None recorded.</li>'}</ul>
  <h2>Recommended actions</h2>
  <ul>${report.recommendedActions.map((row) => `<li>${escapeHtml(row)}</li>`).join('')}</ul>
</body>
</html>
`;
}
