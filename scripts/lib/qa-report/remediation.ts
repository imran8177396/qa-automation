import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../paths';

export const REMEDIATION_CONFIG_PATH = path.join(ROOT, 'config', 'remediation.json');

export const REMEDIATION_SEVERITIES = ['High', 'Medium', 'Low'] as const;
export type RemediationSeverity = (typeof REMEDIATION_SEVERITIES)[number];

export interface RemediationRule {
  severity: RemediationSeverity;
  fix: string;
}

export interface RemediationConfig {
  rules: Record<string, RemediationRule>;
  messagePatterns: Array<RemediationRule & { match: string; rule: string }>;
  areaDefaults: Record<string, RemediationSeverity>;
}

export interface Remediation {
  severity: RemediationSeverity;
  /** Matched config key, or null when no rule-based fix is configured. */
  ruleKey: string | null;
  fix: string | null;
}

function isSeverity(value: unknown): value is RemediationSeverity {
  return REMEDIATION_SEVERITIES.includes(value as RemediationSeverity);
}

function assertRule(where: string, row: unknown): asserts row is RemediationRule {
  const candidate = row as Partial<RemediationRule> | null;
  if (!candidate || !isSeverity(candidate.severity) || typeof candidate.fix !== 'string' || !candidate.fix.trim()) {
    throw new Error(`${where}: severity must be High, Medium, or Low and fix must be a non-empty string.`);
  }
}

export function parseRemediationConfig(raw: unknown, source = REMEDIATION_CONFIG_PATH): RemediationConfig {
  const input = (raw ?? {}) as Partial<RemediationConfig>;
  const rules = input.rules ?? {};
  for (const [key, row] of Object.entries(rules)) assertRule(`${source} rules.${key}`, row);
  const messagePatterns = input.messagePatterns ?? [];
  messagePatterns.forEach((row, index) => {
    assertRule(`${source} messagePatterns[${index}]`, row);
    if (!row.match?.trim() || !row.rule?.trim()) {
      throw new Error(`${source} messagePatterns[${index}]: match and rule are required.`);
    }
  });
  const areaDefaults = input.areaDefaults ?? {};
  for (const [area, severity] of Object.entries(areaDefaults)) {
    if (!isSeverity(severity)) throw new Error(`${source} areaDefaults.${area}: severity must be High, Medium, or Low.`);
  }
  if (!areaDefaults.default) throw new Error(`${source} areaDefaults.default is required.`);
  return { rules, messagePatterns, areaDefaults };
}

export function loadRemediationConfig(file = REMEDIATION_CONFIG_PATH): RemediationConfig {
  return parseRemediationConfig(JSON.parse(fs.readFileSync(file, 'utf8')), file);
}

/** Exact rule id first, then the first message pattern contained in the description. */
export function remediationFor(
  defect: { rule: string | null; area: string; description: string },
  config: RemediationConfig
): Remediation {
  const rule = defect.rule?.trim();
  const byRule = rule ? config.rules[rule] : undefined;
  if (rule && byRule) return { severity: byRule.severity, ruleKey: rule, fix: byRule.fix };
  const text = defect.description.toLowerCase();
  const pattern = config.messagePatterns.find((row) => text.includes(row.match.toLowerCase()));
  if (pattern) return { severity: pattern.severity, ruleKey: pattern.rule, fix: pattern.fix };
  const area = defect.area.split(' / ')[0]?.trim() ?? '';
  return { severity: config.areaDefaults[area] ?? config.areaDefaults.default!, ruleKey: null, fix: null };
}
