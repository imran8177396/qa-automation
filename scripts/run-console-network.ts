import fs from 'fs';
import path from 'path';
import { PATHS } from './lib/paths';
import { loadConfig } from './lib/load-config';
import { logError, logStep, logSuccess, logWarn } from './lib/logger';
import { readJsonIfExists, writeJson } from './discovery/write-json';
import type { PageMap } from './discovery/page-map';
import type { DiscoveryResult } from './discovery/types';
import { collectConsoleNetworkFindings } from './console-network/collect';
import { buildConsoleNetworkSummary, renderConsoleNetworkFindingsMarkdown } from './console-network/findings';
import { CONSOLE_NETWORK_DISCLAIMER, type ConsoleNetworkFinding, type ConsoleNetworkSummary } from './console-network/types';

function writeReports(summary: ConsoleNetworkSummary): void {
  writeJson(path.join(PATHS.reports.consoleNetwork, 'summary.json'), summary);
  writeJson(path.join(PATHS.reports.consoleNetwork, 'results.json'), summary);
  fs.writeFileSync(
    path.join(PATHS.reports.consoleNetwork, 'findings.md'),
    renderConsoleNetworkFindingsMarkdown(summary),
    'utf8'
  );
}

function logStatusTable(findings: ConsoleNetworkFinding[]): void {
  for (const row of findings) {
    if (row.status === 'PASS') continue;
    console.log(`${row.status}\t${row.rule}\t${row.page}\t${row.actual ?? row.detail}`);
  }
}

async function main(): Promise<void> {
  logStep('Console errors and failed requests');
  logWarn(CONSOLE_NETWORK_DISCLAIMER);
  fs.mkdirSync(PATHS.reports.consoleNetwork, { recursive: true });

  const config = loadConfig();
  if (config.consoleNetwork?.enabled === false) {
    writeReports(
      buildConsoleNetworkSummary({
        target: config.urls.website ?? null,
        findings: [
          {
            status: 'NOT_RUN',
            rule: 'console-network-enabled',
            severity: 'info',
            page: 'site-wide',
            detail: 'consoleNetwork.enabled is false in qa.config.json.',
            expected: 'consoleNetwork.enabled true to run this check',
            actual: 'false',
          },
        ],
        pagesChecked: 0,
        pagesNotRun: 0,
      })
    );
    logWarn('Console/network check NOT_RUN — consoleNetwork.enabled is false');
    return;
  }

  const pageMap = readJsonIfExists<PageMap>(PATHS.pageMapFile);
  const discovery = readJsonIfExists<DiscoveryResult>(PATHS.discoveryFile);
  if (!pageMap && !discovery) {
    writeReports(
      buildConsoleNetworkSummary({
        target: config.urls.website ?? null,
        findings: [
          {
            status: 'NOT_RUN',
            rule: 'discovery',
            severity: 'medium',
            page: 'site-wide',
            detail: 'Discovery page map and discovery.json are missing — run discovery first.',
            expected: 'discovery/page-map.json or reports/discovery/discovery.json',
            actual: 'absent',
          },
        ],
        pagesChecked: 0,
        pagesNotRun: 0,
      })
    );
    logError('Console/network check NOT_RUN — discovery artifacts missing');
    process.exit(1);
  }

  const { findings, pagesChecked, pagesNotRun, target } = await collectConsoleNetworkFindings({
    pageMap,
    discovery,
    config,
  });
  const summary = buildConsoleNetworkSummary({ target, findings, pagesChecked, pagesNotRun });
  writeReports(summary);

  logStatusTable(findings);
  logStep(
    `${summary.status} · pages checked ${pagesChecked} · pages NOT_RUN ${pagesNotRun} · PASS ${summary.passCount} · FAIL ${summary.failCount} · NOT_RUN ${summary.notRunCount}`
  );
  if (summary.status === 'PASS') {
    logSuccess('Console/network check completed — no console errors or 4xx/5xx responses on checked pages');
    return;
  }
  if (summary.status === 'NOT_RUN') {
    logError('Console/network check NOT_RUN — no page was checked; see reports/console-network/');
  } else {
    logError(`${summary.failCount} console/network FAIL finding(s) — see reports/console-network/`);
  }
  process.exit(1);
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
