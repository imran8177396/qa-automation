import fs from 'fs';
import path from 'path';
import { spawnSync, type SpawnSyncReturns } from 'child_process';
import { PATHS } from '../../lib/paths';
import { killProcessTree } from '../../orchestrator/spawn-stage';
import type { QaConfig } from '../../types';
import type { SecurityFinding, SecuritySummary } from '../types';
import { activeScanPermitted, buildZapPlan, executableLooksPresent, resolveZapSettings, type ZapSettings } from './plan';
import { parseTraditionalJson } from './parse';

export interface ZapRunResult {
  enabled: boolean;
  record: NonNullable<SecuritySummary['zap']> | null;
  findings: SecurityFinding[];
}

type ConfidenceKey = NonNullable<SecuritySummary['zap']>['byConfidence'];

function emptyConfidence(): ConfidenceKey {
  return { 'false-positive': 0, low: 0, medium: 0, high: 0, confirmed: 0, unknown: 0 };
}

function scannerFinding(status: SecurityFinding['status'], detail: string): SecurityFinding {
  return {
    status,
    rule: 'zap-scanner',
    severity: 'info',
    detail,
    expected: 'ZAP Automation Framework completes and writes traditional-json',
    actual: detail,
  };
}

function baseRecord(
  settings: ZapSettings,
  target: string,
  started: Date,
  ended: Date,
  status: NonNullable<SecuritySummary['zap']>['status'],
  exitCode: number | null,
  rawReport: string | null,
  planFile: string | null,
  logFile: string | null,
  errors: string[],
  skipped: string[],
  alerts: Array<{ severity: SecurityFinding['severity']; confidence: string }>,
  activeIncluded: boolean
): NonNullable<SecuritySummary['zap']> {
  const bySeverity = { high: 0, medium: 0, low: 0, info: 0 };
  const byConfidence = emptyConfidence();
  for (const alert of alerts) {
    bySeverity[alert.severity] += 1;
    const key = alert.confidence as keyof ConfidenceKey;
    if (key in byConfidence) byConfidence[key] += 1;
    else byConfidence.unknown += 1;
  }
  return {
    enabled: true,
    scanner: 'OWASP ZAP Automation Framework',
    version: null,
    profile: settings.profile,
    activeScan: activeIncluded,
    target,
    status,
    startedAt: started.toISOString(),
    endedAt: ended.toISOString(),
    durationMs: ended.getTime() - started.getTime(),
    exitCode,
    alertCount: alerts.length,
    bySeverity,
    byConfidence,
    rawReport,
    planFile,
    logFile,
    errors,
    skipped,
  };
}

export interface ZapSpawn {
  (command: { file: string; args: string[] }, timeoutMs: number, logPath: string): SpawnSyncReturns<string>;
}

function defaultSpawn(command: { file: string; args: string[] }, timeoutMs: number, logPath: string): SpawnSyncReturns<string> {
  const result = spawnSync(command.file, command.args, {
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
    timeout: timeoutMs,
  });
  fs.writeFileSync(logPath, `${result.stdout ?? ''}\n${result.stderr ?? ''}`, 'utf8');
  if (result.error && (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT' && result.pid) {
    killProcessTree(result.pid);
  }
  return result;
}

function commandOnPath(name: string): boolean {
  const finder = process.platform === 'win32' ? 'where.exe' : 'which';
  const probe = spawnSync(finder, [name], { encoding: 'utf8', shell: false, windowsHide: true });
  return probe.status === 0;
}

function resolveCommand(settings: ZapSettings, planPath: string, outDir: string): { file: string; args: string[] } | null {
  if (settings.runtime === 'docker') {
    if (!commandOnPath('docker')) return null;
    return {
      file: 'docker',
      args: [
        'run',
        '--rm',
        '-v',
        `${outDir}:/zap/wrk:rw`,
        '-t',
        settings.dockerImage,
        'zap.sh',
        '-cmd',
        '-autorun',
        '/zap/wrk/plan.yaml',
      ],
    };
  }
  if (!executableLooksPresent(settings.executable)) return null;
  if (process.platform === 'win32' && settings.executable.toLowerCase().endsWith('.bat')) {
    const comspec = process.env.ComSpec || 'cmd.exe';
    return {
      file: comspec,
      args: ['/d', '/s', '/c', settings.executable, '-cmd', '-autorun', planPath],
    };
  }
  return { file: settings.executable, args: ['-cmd', '-autorun', planPath] };
}

export function runZapScan(input: {
  config: QaConfig;
  target: string;
  spawnImpl?: ZapSpawn;
  outDir?: string;
}): ZapRunResult {
  const settings = resolveZapSettings(input.config);
  if (!settings.enabled) return { enabled: false, record: null, findings: [] };

  const started = new Date();
  const outDir = input.outDir ?? path.join(PATHS.reports.security, 'zap');
  fs.mkdirSync(outDir, { recursive: true });
  const findings: SecurityFinding[] = [];
  const skipped: string[] = [];

  if (!settings.authorized) {
    const detail = 'ZAP is enabled but security.zap.authorized is not true. The scan was not started.';
    findings.push(scannerFinding('BLOCKED', detail));
    return { enabled: true, findings, record: baseRecord(settings, input.target, started, new Date(), 'blocked', null, null, null, null, [detail], skipped, [], false) };
  }

  let origin = input.target;
  try {
    const url = new URL(input.target);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocol');
    origin = url.origin;
  } catch {
    const detail = 'ZAP target is not an http(s) URL. The scan was not started.';
    findings.push(scannerFinding('BLOCKED', detail));
    return { enabled: true, findings, record: baseRecord(settings, input.target, started, new Date(), 'blocked', null, null, null, null, [detail], skipped, [], false) };
  }

  const active = activeScanPermitted(settings, origin);
  if (settings.profile === 'full' && settings.activeScan && !active.allowed) {
    skipped.push(active.reason);
    findings.push(scannerFinding('BLOCKED', active.reason));
  }

  const reportFile = 'zap-traditional.json';
  const plan = buildZapPlan({
    settings,
    target: origin,
    reportDir: settings.runtime === 'docker' ? '/zap/wrk' : outDir,
    reportFile,
  });
  const planPath = path.join(outDir, 'plan.yaml');
  fs.writeFileSync(planPath, plan.yaml, 'utf8');
  if (plan.yaml.includes('password:') && !plan.yaml.includes('${')) {
    findings.push(scannerFinding('BLOCKED', 'The ZAP plan contained a raw secret. The scan was not started.'));
    return { enabled: true, findings, record: baseRecord(settings, origin, started, new Date(), 'blocked', null, null, planPath, null, ['raw secret in plan'], skipped, [], false) };
  }

  const command = input.spawnImpl
    ? { file: settings.executable || 'zap.bat', args: ['-cmd', '-autorun', planPath] }
    : resolveCommand(settings, planPath, outDir);
  if (!command) {
    const detail =
      settings.runtime === 'docker'
        ? 'docker was not found on PATH. ZAP was not started.'
        : 'ZAP executable was not found. Set security.zap.executable or ZAP_EXECUTABLE to zap.bat.';
    findings.push(scannerFinding('NOT_TESTED', detail));
    return { enabled: true, findings, record: baseRecord(settings, origin, started, new Date(), 'failed', null, null, planPath, null, [detail], skipped, [], false) };
  }

  const logPath = path.join(outDir, 'zap.log');
  const spawnImpl = input.spawnImpl ?? defaultSpawn;
  const result = spawnImpl(command, settings.timeoutMs, logPath);
  const ended = new Date();
  const timedOut = Boolean(result.error && (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT');
  const rawReport = path.join(outDir, reportFile);
  const reportExists = fs.existsSync(rawReport);

  if (timedOut) {
    const detail = `ZAP exceeded ${settings.timeoutMs}ms and the process was terminated.`;
    findings.push(scannerFinding('BLOCKED', detail));
    return { enabled: true, findings, record: baseRecord(settings, origin, started, ended, 'timed-out', result.status, null, planPath, logPath, [detail], skipped, [], false) };
  }
  if (result.status !== 0 || !reportExists) {
    const detail = !reportExists
      ? `ZAP exited ${result.status ?? 'null'} without a traditional-json report. This is a scanner error, not a vulnerability.`
      : `ZAP exited ${result.status}. The report was kept and is not a clean pass.`;
    findings.push(scannerFinding('BLOCKED', detail));
    return {
      enabled: true,
      findings,
      record: baseRecord(settings, origin, started, ended, reportExists ? 'incomplete' : 'failed', result.status, reportExists ? rawReport : null, planPath, logPath, [detail], skipped, [], false),
    };
  }

  let parsed: ReturnType<typeof parseTraditionalJson>;
  try {
    parsed = parseTraditionalJson(JSON.parse(fs.readFileSync(rawReport, 'utf8')));
  } catch {
    const detail = 'ZAP report JSON could not be parsed. The scan is incomplete.';
    findings.push(scannerFinding('BLOCKED', detail));
    return { enabled: true, findings, record: baseRecord(settings, origin, started, ended, 'incomplete', result.status, rawReport, planPath, logPath, [detail], skipped, [], false) };
  }
  if (parsed.error) {
    findings.push(scannerFinding('BLOCKED', parsed.error));
    return { enabled: true, findings, record: baseRecord(settings, origin, started, ended, 'incomplete', result.status, rawReport, planPath, logPath, [parsed.error], skipped, [], false) };
  }
  if (parsed.alerts.length === 0) {
    findings.push(scannerFinding('PASS', 'ZAP baseline completed. The traditional-json report contains no alerts.'));
  }
  for (const alert of parsed.alerts) findings.push(alert.finding);
  return {
    enabled: true,
    findings,
    record: baseRecord(
      settings,
      origin,
      started,
      ended,
      'completed',
      result.status,
      rawReport,
      planPath,
      logPath,
      [],
      skipped,
      parsed.alerts.map((row) => ({ severity: row.severity, confidence: row.confidence })),
      plan.activeIncluded
    ),
  };
}
