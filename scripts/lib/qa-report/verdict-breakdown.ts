/** Layer 1 verdict breakdown: one row per testing dimension, read from the orchestrator stage results (never recomputed). */

export interface VerdictStageInput {
  name: string;
  status: string;
  exitCode?: number | string | null;
  reason?: string | null;
}

export interface VerdictBreakdownRow {
  dimension: string;
  status: string;
  reason: string;
  /** NOT_EXECUTED because the module is NOT_APPLICABLE for this target — rendered muted. */
  muted: boolean;
}

/** Dimensions in display order, each mapped to the orchestrator stage name that carries its result. */
export const VERDICT_DIMENSIONS: ReadonlyArray<{ dimension: string; stage: string }> = [
  { dimension: 'UI/E2E', stage: 'Playwright UI/E2E' },
  { dimension: 'Visual regression', stage: 'Visual testing' },
  { dimension: 'Responsive', stage: 'Responsive testing' },
  { dimension: 'Cross-browser', stage: 'Cross-browser testing' },
  { dimension: 'Accessibility', stage: 'Accessibility testing' },
  { dimension: 'Security QA', stage: 'Security QA' },
  { dimension: 'SEO', stage: 'SEO QA' },
  { dimension: 'Content QA', stage: 'Content QA' },
  { dimension: 'Performance (JMeter liveness)', stage: 'UI performance + JMeter smoke (liveness only)' },
  { dimension: 'API', stage: 'Postman API' },
  { dimension: 'Workflows', stage: 'Combined UI+API workflows' },
  { dimension: 'Regression', stage: 'Regression tests' },
];

const NOT_RUN_STATUS = 'NOT_EXECUTED';

function oneLine(text: string, max = 220): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function reasonFor(stage: VerdictStageInput): string {
  const reason = (stage.reason ?? '').trim();
  const code = stage.exitCode == null || stage.exitCode === 'n/a' ? null : String(stage.exitCode);
  if (reason && !/^exit code \d+$/i.test(reason)) return oneLine(reason);
  if (reason) return `stage exited with code ${code ?? reason.replace(/\D+/g, '')} — see the matching evidence section for the failing items`;
  if (code === '0') return 'stage completed with exit code 0';
  if (code) return `stage exited with code ${code} — see the matching evidence section for the failing items`;
  return 'no stage reason was recorded';
}

export function buildVerdictBreakdown(stages: VerdictStageInput[]): VerdictBreakdownRow[] {
  return VERDICT_DIMENSIONS.map(({ dimension, stage }) => {
    const found = stages.find((row) => row.name === stage);
    if (!found) {
      return {
        dimension,
        status: NOT_RUN_STATUS,
        reason: `stage "${stage}" was not present in the orchestrator results`,
        muted: false,
      };
    }
    const status = found.status === 'NOT_RUN' ? 'NOT_RUN' : found.status;
    return {
      dimension,
      status,
      reason: reasonFor(found),
      muted: status === NOT_RUN_STATUS && /^NOT_APPLICABLE\b/i.test((found.reason ?? '').trim()),
    };
  });
}
