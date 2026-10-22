import type { SecurityFinding } from '../types';

export interface ZapAlertInstance {
  uri?: string;
  method?: string;
  evidence?: string;
}

export interface ZapAlert {
  alert?: string;
  name?: string;
  riskcode?: string;
  confidence?: string;
  pluginid?: string;
  instances?: ZapAlertInstance[];
}

const RISK: Record<string, SecurityFinding['severity']> = {
  '3': 'high',
  '2': 'medium',
  '1': 'low',
  '0': 'info',
};

const CONFIDENCE = ['false-positive', 'low', 'medium', 'high', 'confirmed'] as const;

export function confidenceLabel(code: string | undefined): (typeof CONFIDENCE)[number] | 'unknown' {
  const index = Number(code);
  return CONFIDENCE[index] ?? 'unknown';
}

export function sanitizeZapText(value: string): string {
  return value
    .replace(/authorization:\s*\S+/gi, 'authorization: [REDACTED]')
    .replace(/set-cookie:\s*\S+/gi, 'set-cookie: [REDACTED]')
    .replace(/bearer\s+\S+/gi, 'bearer [REDACTED]')
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .slice(0, 300);
}

export function parseTraditionalJson(raw: unknown): {
  alerts: Array<{ finding: SecurityFinding; severity: SecurityFinding['severity']; confidence: string }>;
  error: string | null;
} {
  if (!raw || typeof raw !== 'object') {
    return { alerts: [], error: 'ZAP report is missing or not an object.' };
  }
  const site = (raw as { site?: unknown }).site;
  const sites = Array.isArray(site) ? site : site && typeof site === 'object' ? [site] : [];
  if (sites.length === 0) {
    return { alerts: [], error: 'ZAP report has no site array. The scan is incomplete.' };
  }
  const alerts: Array<{ finding: SecurityFinding; severity: SecurityFinding['severity']; confidence: string }> = [];
  for (const entry of sites) {
    const rows = (entry as { alerts?: unknown }).alerts;
    if (!Array.isArray(rows)) continue;
    for (const row of rows as ZapAlert[]) {
      const severity = RISK[String(row.riskcode ?? '')] ?? 'info';
      const confidence = confidenceLabel(row.confidence);
      const instance = row.instances?.[0];
      const name = sanitizeZapText(row.name || row.alert || 'ZAP alert');
      const uri = sanitizeZapText(instance?.uri ?? '');
      const evidence = sanitizeZapText(instance?.evidence ?? '');
      const status: SecurityFinding['status'] =
        severity === 'high' || severity === 'medium' ? 'FAIL' : severity === 'low' ? 'WARNING' : 'NOTE';
      alerts.push({
        severity,
        confidence,
        finding: {
          status,
          rule: `zap:${row.pluginid ?? 'alert'}`,
          severity,
          detail: `${name} (confidence ${confidence})${evidence ? ` evidence: ${evidence}` : ''}`,
          page: uri || undefined,
          expected: 'no ZAP alert at this risk',
          actual: name,
        },
      });
    }
  }
  return { alerts, error: null };
}
