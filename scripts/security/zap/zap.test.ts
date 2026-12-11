import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { SpawnSyncReturns } from 'node:child_process';
import type { QaConfig } from '../../types';
import { activeScanPermitted, buildZapPlan, resolveZapSettings } from './plan';
import { parseTraditionalJson, sanitizeZapText } from './parse';
import { runZapScan } from './run';

function config(zap: NonNullable<NonNullable<QaConfig['security']>['zap']>): QaConfig {
  return { security: { enabled: true, zap } } as QaConfig;
}

function spawnOk(reportPath: string, body: string) {
  return (_command: { file: string; args: string[] }, _timeout: number, logPath: string): SpawnSyncReturns<string> => {
    fs.writeFileSync(reportPath, body, 'utf8');
    fs.writeFileSync(logPath, 'zap log', 'utf8');
    return { status: 0, stdout: '', stderr: '', pid: 1, output: [], signal: null, error: undefined } as SpawnSyncReturns<string>;
  };
}

describe('ZAP adapter', () => {
  it('leaves security unchanged when ZAP is disabled', () => {
    const result = runZapScan({ config: config({ enabled: false }), target: 'https://example.com' });
    assert.equal(result.enabled, false);
    assert.equal(result.findings.length, 0);
    assert.equal(result.record, null);
  });

  it('does not start when authorization or the executable is missing', () => {
    const denied = runZapScan({
      config: config({ enabled: true, authorized: false, executable: 'C:\\missing\\zap.bat' }),
      target: 'https://example.com',
    });
    assert.equal(denied.record?.status, 'blocked');
    assert.equal(denied.findings[0]?.status, 'BLOCKED');
    assert.equal(denied.findings.some((row) => row.rule.startsWith('zap:') && row.status === 'FAIL'), false);

    const missing = runZapScan({
      config: config({ enabled: true, authorized: true, executable: 'C:\\missing\\zap.bat' }),
      target: 'https://example.com',
      outDir: fs.mkdtempSync(path.join(os.tmpdir(), 'zap-missing-')),
    });
    assert.equal(missing.record?.status, 'failed');
    assert.equal(missing.findings[0]?.status, 'NOT_TESTED');
  });

  it('records a completed scan with no alerts as a scanner pass', () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zap-empty-'));
    const report = path.join(outDir, 'zap-traditional.json');
    const result = runZapScan({
      config: config({ enabled: true, authorized: true, executable: 'C:\\zap\\zap.bat', profile: 'baseline' }),
      target: 'http://127.0.0.1:4173/',
      outDir,
      spawnImpl: spawnOk(report, JSON.stringify({ site: [{ name: 'http://127.0.0.1:4173', alerts: [] }] })),
    });
    assert.equal(result.record?.status, 'completed');
    assert.equal(result.record?.alertCount, 0);
    assert.equal(result.findings[0]?.status, 'PASS');
  });

  it('maps high and low alerts and keeps confidence', () => {
    const parsed = parseTraditionalJson({
      site: [
        {
          alerts: [
            { pluginid: '1', name: 'High issue', riskcode: '3', confidence: '3', instances: [{ uri: 'http://127.0.0.1/', evidence: 'aaa' }] },
            { pluginid: '2', name: 'Low issue', riskcode: '1', confidence: '1', instances: [{ uri: 'http://127.0.0.1/a', evidence: 'bbb' }] },
          ],
        },
      ],
    });
    assert.equal(parsed.error, null);
    assert.equal(parsed.alerts[0]?.finding.status, 'FAIL');
    assert.equal(parsed.alerts[0]?.severity, 'high');
    assert.equal(parsed.alerts[0]?.confidence, 'high');
    assert.equal(parsed.alerts[1]?.finding.status, 'WARNING');
  });

  it('treats malformed output and a non-zero exit as incomplete, not a vulnerability pass', () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zap-bad-'));
    const result = runZapScan({
      config: config({ enabled: true, authorized: true, executable: 'C:\\zap\\zap.bat' }),
      target: 'http://127.0.0.1:4173/',
      outDir,
      spawnImpl: (_command, _timeout, logPath) => {
        fs.writeFileSync(path.join(outDir, 'zap-traditional.json'), '{', 'utf8');
        fs.writeFileSync(logPath, 'broken', 'utf8');
        return { status: 0, stdout: '', stderr: '', pid: 1, output: [], signal: null, error: undefined } as SpawnSyncReturns<string>;
      },
    });
    assert.equal(result.record?.status, 'incomplete');
    assert.equal(result.findings[0]?.rule, 'zap-scanner');
    assert.notEqual(result.findings[0]?.status, 'PASS');
    assert.equal(parseTraditionalJson(null).error !== null, true);
  });

  it('records a timeout without calling it a finding pass', () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zap-time-'));
    const error = new Error('timed out') as NodeJS.ErrnoException;
    error.code = 'ETIMEDOUT';
    const result = runZapScan({
      config: config({ enabled: true, authorized: true, executable: 'C:\\zap\\zap.bat', timeoutMs: 1000 }),
      target: 'http://127.0.0.1:4173/',
      outDir,
      spawnImpl: (_command, _timeout, logPath) => {
        fs.writeFileSync(logPath, 'partial', 'utf8');
        return { status: null, stdout: '', stderr: '', pid: 9, output: [], signal: null, error } as SpawnSyncReturns<string>;
      },
    });
    assert.equal(result.record?.status, 'timed-out');
    assert.equal(result.findings[0]?.status, 'BLOCKED');
  });

  it('refuses an active scan of a public host and keeps baseline jobs', () => {
    const settings = resolveZapSettings(
      config({
        enabled: true,
        authorized: true,
        profile: 'full',
        activeScan: true,
        allowActiveHosts: [],
        executable: 'C:\\zap\\zap.bat',
      })
    );
    const decision = activeScanPermitted(settings, 'https://www.example.com/');
    assert.equal(decision.allowed, false);
    const plan = buildZapPlan({
      settings,
      target: 'https://www.example.com/',
      reportDir: 'C:\\out',
      reportFile: 'zap-traditional.json',
    });
    assert.equal(plan.activeIncluded, false);
    assert.equal(plan.yaml.includes('type: activeScan'), false);
    assert.equal(plan.yaml.includes('type: passiveScan-wait'), true);
    const local = activeScanPermitted(
      resolveZapSettings(config({ enabled: true, profile: 'full', activeScan: true, allowActiveHosts: [] })),
      'http://127.0.0.1:8080/'
    );
    assert.equal(local.allowed, true);
  });

  it('redacts secrets in evidence and does not put password values in the plan', () => {
    assert.match(sanitizeZapText('Authorization: Bearer secret-token'), /REDACTED/);
    const plan = buildZapPlan({
      settings: resolveZapSettings(
        config({
          enabled: true,
          authorized: true,
          authentication: { enabled: true, usernameEnv: 'ZAP_USERNAME', passwordEnv: 'ZAP_PASSWORD' },
        })
      ),
      target: 'http://127.0.0.1:4173/',
      reportDir: 'C:\\out',
      reportFile: 'zap-traditional.json',
    });
    assert.match(plan.yaml, /\$\{ZAP_PASSWORD\}/);
    assert.equal(plan.yaml.includes('secret-token'), false);
  });
});
