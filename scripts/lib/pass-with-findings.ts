import { loadConfig } from './load-config';

/**
 * PASS_WITH_FINDINGS: a stage that raised findings, none Critical or High, and few enough relative to the checks
 * it ran that they do not make the stage a hard FAIL. Security, accessibility and visual are never eligible.
 */
export const PASS_WITH_FINDINGS = 'PASS_WITH_FINDINGS';

/** Orchestrator stage keys allowed to resolve to PASS_WITH_FINDINGS. */
export const PASS_WITH_FINDINGS_STAGE_KEYS = ['content', 'seo', 'console-network', 'smoke', 'localization'] as const;

export function isPassWithFindingsEligibleStage(key: string): boolean {
  return (PASS_WITH_FINDINGS_STAGE_KEYS as readonly string[]).includes(key);
}

export const DEFAULT_PASS_WITH_FINDINGS_MAX_RATE = 0.02;

/** Threshold from qa.config.json statusPolicy.passWithFindingsMaxRate; 0.02 when unset or invalid. */
export function passWithFindingsMaxRate(): number {
  try {
    const value = loadConfig().statusPolicy?.passWithFindingsMaxRate;
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : DEFAULT_PASS_WITH_FINDINGS_MAX_RATE;
  } catch {
    return DEFAULT_PASS_WITH_FINDINGS_MAX_RATE;
  }
}

interface FindingRow {
  status?: string;
  severity?: string;
}

/** The parts of an engine/stage summary the rule needs. Everything is optional because summaries differ. */
export interface FindingStats {
  failCount?: number;
  passCount?: number;
  warningCount?: number;
  bySeverity?: { critical?: number; high?: number };
  findings?: FindingRow[];
  results?: FindingRow[];
}

const BLOCKING_SEVERITIES = new Set(['critical', 'high']);

/**
 * Severity of the findings. Prefers the failing rows themselves; falls back to the summary's severity tally.
 * Returns null when severity cannot be established — the rule then does not apply (never assumed benign).
 */
function hasBlockingFinding(stats: FindingStats): boolean | null {
  const rows = stats.findings ?? stats.results;
  if (rows && rows.length > 0) {
    const failing = rows.filter((row) => (row.status ?? '').toUpperCase() === 'FAIL');
    if (failing.length === 0) return false;
    if (failing.some((row) => !row.severity)) {
      return stats.bySeverity ? (stats.bySeverity.critical ?? 0) + (stats.bySeverity.high ?? 0) > 0 : null;
    }
    return failing.some((row) => BLOCKING_SEVERITIES.has(String(row.severity).toLowerCase()));
  }
  if (stats.bySeverity) return (stats.bySeverity.critical ?? 0) + (stats.bySeverity.high ?? 0) > 0;
  return null;
}

/** findings > 0, none Critical/High, and findings are under maxRate of the checks run (pass + fail + warning). */
export function qualifiesForPassWithFindings(stats: FindingStats, maxRate: number = passWithFindingsMaxRate()): boolean {
  const findings = stats.failCount ?? 0;
  if (findings <= 0) return false;
  const checks = (stats.passCount ?? 0) + findings + (stats.warningCount ?? 0);
  if (checks <= 0 || findings / checks >= maxRate) return false;
  return hasBlockingFinding(stats) === false;
}
