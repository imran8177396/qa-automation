import path from 'path';
import { runSync } from './sync-from-config';
import { loadConfig } from './lib/load-config';
import { PATHS } from './lib/paths';
import { logError, logStep, logSuccess, logWarn } from './lib/logger';
import { resolveDiscoveryConfig } from './core/scope';
import { ensureLoopbackFixtureForUrl } from './lib/ensure-loopback-fixture';
import { collectResults, writeOrchestratorArtifacts } from './orchestrator/collect';
import { executionGate, isExecutionStage } from './orchestrator/ordering';
import {
  describeInvalidWebsiteUrl,
  parseOrchestratorCli,
  isLoopbackUrl,
  readExistingSeedUrl,
  resolveOrchestratorUrl,
} from './orchestrator/resolve-url';
import { persistCliWebsiteUrl, readLastTargetUrl, websiteTargetEnv } from './lib/last-target';
import { runChildStage, runChildStageAsync, skippedResult } from './orchestrator/spawn-stage';
import { buildStages } from './orchestrator/stages';
import {
  isPipelineTailStageKey,
  PIPELINE_TAIL_STAGE_KEYS,
  REPORTING_STAGE_KEYS,
} from './orchestrator/contract-flow';
import { collectSuiteRollup } from './orchestrator/suite-rollup';
import {
  applyQualityGateToRollup,
  determineQualityGate,
  formatQualityGateBanner,
  loadQualityChecksForGate,
} from './orchestrator/quality-gate';
import { formatUniversalQaFlowHeader } from './orchestrator/universal-qa-flow';
import {
  buildOrchestratorPhasePlan,
  formatOrchestratorPhasesHeader,
} from './orchestrator/phases';
import {
  ORCHESTRATOR_DISCLAIMER,
  type OrchestratorContext,
  type StageDefinition,
  type StageResult,
} from './orchestrator/types';
import { cleanTestData } from './lib/clean-test-data';
import { NO_SKIP_POLICY_STATEMENT, resolveExhaustiveExecutionPolicy } from './lib/no-skip-policy';
import {
  applyExecutionIdentityEnv,
  archiveToHistory,
  beginQaExecution,
  persistExecutionIdentityToOrchestrator,
  type ExecutionIdentity,
} from './lib/qa-report/execution-archive';
import { generateMasterQaReport } from './reporting/generate-master-report';
import { writePdfBesideHtml } from './reporting/write-report-pdf';
import { recordRunHistory } from './orchestrator/record-run-history';
import { writeReconciledOrchestratorSummary } from './orchestrator/reconcile-orchestrator-summary';
import { applyQaRuntimeEnv } from './lib/runtime-env';
import { ensurePlaywrightBrowsersInstalled } from './lib/ensure-playwright-browsers';
import { BROWSER_LAUNCH_PROBE_ENV, probeBrowserLaunches, writeBrowserLaunchProbe } from './lib/browser-launch-probe';
import { playwrightBrowsersToInstall } from './lib/playwright-browsers';
import { fastRetestRecordReason, isFastMode, syncFastModeEnv } from './orchestrator/fast-mode';
import { notExecutedSummary } from './retest/build';
import { writeRetestArtifacts } from './retest/report';
import {
  applyAuthenticationOrchestrationToEnv,
  formatAuthenticationOrchestrationBanner,
  readAuthenticationOrchestration,
} from './orchestrator/authentication-integration';
import { credentialsFromEnv } from './auth/credential-resolver';
import { formatQaAllCommandContract, formatQaAllIntelligenceBriefing } from './intelligence/command-briefing';
import { discardLeftoverExecutionPlan } from './intelligence/orchestrator-bridge';
import { readJsonIfExists } from './discovery/write-json';
import type { QaStrategyPlan } from './intelligence/plan-execution-types';
import type { SiteClassification } from './intelligence/site-classification-types';

function buildContext(url: string, failFast: boolean, extraArgs: string[]): OrchestratorContext {
  const config = loadConfig();
  const discovery = resolveDiscoveryConfig(config.discovery);
  const exhaustive = resolveExhaustiveExecutionPolicy(config.pipeline);

  return {
    url,
    failFast,
    extraArgs,
    playwrightEnabled: config.playwright.enabled !== false,
    postmanEnabled: config.postman.enabled !== false,
    jmeterEnabled: config.jmeter.enabled !== false,
    discoveryEnabled: discovery.enabled,
    dependenciesEnabled: config.dependencies?.enabled !== false,
    securityEnabled: config.security?.enabled !== false,
    seoEnabled: config.seo?.enabled !== false,
    contentEnabled: config.content?.enabled !== false,
    consoleNetworkEnabled: config.consoleNetwork?.enabled !== false,
    intelligenceEnabled: config.intelligence?.enabled !== false,
    failureAnalysisEnabled: config.failureAnalysis?.enabled !== false,
    retestEnabled: config.retest?.enabled !== false,
    reportEnabled: config.report?.enabled !== false,
    exhaustiveExecution: exhaustive.enabled,
  };
}

function stageEnv(url: string, identity?: ExecutionIdentity): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...websiteTargetEnv(url) };
  if (identity) applyExecutionIdentityEnv(identity, env);
  return env;
}

function discoveryArgs(url: string, extraArgs: string[]): string[] {
  const passthrough = extraArgs.filter((arg) => arg.startsWith('--max-pages'));
  try {
    const parsed = new URL(url);
    const hasExplicitPath = parsed.pathname && parsed.pathname !== '/';
    if (hasExplicitPath) return [url, ...passthrough];
  } catch {
    /* fall through */
  }
  const normalized = url.endsWith('/') ? url : `${url}/`;
  return [normalized, ...passthrough];
}

function isAuthorizeHeavyArg(arg: string): boolean {
  return arg === '--authorize-heavy' || arg.startsWith('--authorize-heavy=');
}

function childArgs(stage: StageDefinition, passthroughArgs: string[], extraArgs: string[], url: string): string[] {
  if (stage.key === 'discovery') return discoveryArgs(url, extraArgs);
  const merged = [...(stage.args ?? []), ...passthroughArgs];
  if (stage.key === 'performance') {
    return merged.filter((arg) => !isAuthorizeHeavyArg(arg));
  }
  return merged;
}

function childEnv(stage: StageDefinition, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (stage.key !== 'performance') return env;
  const next = { ...env };
  delete next.QA_PERF_AUTHORIZE;
  return next;
}

function collectStageResult(stage: { id: number; key: string; name: string }): StageResult {
  const now = new Date().toISOString();
  return {
    id: stage.id,
    key: stage.key,
    name: stage.name,
    status: 'PASS',
    exitCode: 0,
    startedAt: now,
    finishedAt: now,
    completedAt: now,
    durationMs: 0,
    reason: 'Aggregated in-process before writing orchestrator summary',
  };
}

function failsFast(status: StageResult['status']): boolean {
  return status === 'FAIL' || status === 'INVALID' || status === 'PARTIAL';
}

function safeSkipReason(stage: StageDefinition, ctx: OrchestratorContext): string | null {
  try {
    return stage.skip?.(ctx) ?? null;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logWarn(`Stage ${stage.key} skip() threw (${message}); treating as runnable. Missing plan → run.`);
    return null;
  }
}

function discardPlanIfIntelligenceDidNotComplete(result: StageResult): void {
  if (result.key !== 'intelligence') return;
  if (result.status === 'PASS' || result.status === 'RECORDED') return;
  if (discardLeftoverExecutionPlan()) {
    logWarn(
      'Leftover execution-plan.json discarded because intelligence did not complete in this run. Missing plan → execute stages stay compatible (not silently skipped).'
    );
  }
}

/**
 * `--fast` does not re-run failures. Original reports/failures/ files are not opened or rewritten.
 */
function recordFastRetestNotTested(input: {
  stage: StageDefinition;
  results: StageResult[];
  url: string;
  failFast: boolean;
}): void {
  writeRetestArtifacts(
    notExecutedSummary({
      reason: fastRetestRecordReason(),
      enabled: true,
      automationOnly: true,
      outcome: 'NOT_EXECUTED',
    })
  );
  input.results.push(skippedResult(input.stage, fastRetestRecordReason()));
  writeOrchestratorArtifacts({
    url: input.url,
    failFast: input.failFast,
    results: input.results,
  });
}

function shouldRunPipelineTailStage(results: StageResult[], key: string): boolean {
  const row = results.find((r) => r.key === key);
  if (!row) return true;
  if (key === 'report' && (row.status === 'FAIL' || row.status === 'PARTIAL' || row.status === 'INVALID')) {
    return true;
  }
  return false;
}

function dropPipelineTailStageResult(results: StageResult[], key: string): void {
  const index = results.findIndex((r) => r.key === key);
  if (index >= 0) results.splice(index, 1);
}

/** Collect, coverage, analyze, retest, Allure, Playwright HTML, final summary — never omitted. */
async function ensurePipelineTailStages(input: {
  stages: StageDefinition[];
  results: StageResult[];
  ctx: OrchestratorContext;
  passthroughArgs: string[];
  extraArgs: string[];
  env: NodeJS.ProcessEnv;
  effectiveUrl: string;
  failFast: boolean;
}): Promise<void> {
  for (const key of PIPELINE_TAIL_STAGE_KEYS) {
    if (!shouldRunPipelineTailStage(input.results, key)) continue;
    if (input.results.some((row) => row.key === key)) {
      dropPipelineTailStageResult(input.results, key);
    }

    const stage = input.stages.find((row) => row.key === key);
    if (!stage) continue;

    if (stage.key === 'collect') {
      input.results.push(collectStageResult(stage));
      writeOrchestratorArtifacts({
        url: input.effectiveUrl,
        failFast: input.failFast,
        results: input.results,
      });
      continue;
    }

    const skipReason = safeSkipReason(stage, input.ctx);
    if (stage.key === 'retest' && isFastMode()) {
      recordFastRetestNotTested({
        stage,
        results: input.results,
        url: input.effectiveUrl,
        failFast: input.failFast,
      });
      continue;
    }
    if (skipReason) {
      input.results.push(skippedResult(stage, skipReason));
      writeOrchestratorArtifacts({
        url: input.effectiveUrl,
        failFast: input.failFast,
        results: input.results,
      });
      continue;
    }

    logStep(`${stage.name} (pipeline tail — always runs through final report)`);
    const result = await runChildStage(stage, childArgs(stage, input.passthroughArgs, input.extraArgs, input.effectiveUrl), {
      env: childEnv(stage, input.env),
    });
    input.results.push(result);
    writeOrchestratorArtifacts({
      url: input.effectiveUrl,
      failFast: input.failFast,
      results: input.results,
    });
  }
}

async function main(): Promise<void> {
  applyQaRuntimeEnv(process.env);
  const startedAt = new Date();
  const { url: cliUrl, failFast, keepArtifacts, extraArgs, fast } = parseOrchestratorCli();
  // Reject a malformed --url before it is persisted or previous artifacts are cleaned.
  const invalidCliUrl = cliUrl ? describeInvalidWebsiteUrl(cliUrl) : null;
  if (invalidCliUrl) {
    logError(`${invalidCliUrl}\nqa:all did not start. Example: npm run qa:all -- --url "https://your-site.com/"`);
    process.exit(1);
  }
  syncFastModeEnv(fast, process.env);
  if (fast) {
    logWarn('QUICK CHECK (--fast) — not a full run. Chromium only. Firefox and WebKit are NOT_TESTED. Retest is NOT_TESTED.');
  }
  const config = loadConfig();
  persistCliWebsiteUrl(cliUrl);
  if (cliUrl) Object.assign(process.env, websiteTargetEnv(cliUrl));
  const identity = beginQaExecution({
    startedAt,
    testSuite: 'qa:all',
    baseUrlHint: cliUrl || process.env.QA_WEBSITE_URL || readLastTargetUrl() || config.urls.website,
  });
  applyExecutionIdentityEnv(identity);

  logStep(`${config.project.name} — qa:all orchestrator`);
  const browsers = ensurePlaywrightBrowsersInstalled();
  if (!browsers.installed) {
    logWarn(`Playwright browsers incomplete before stages: ${browsers.detail}`);
  } else if (browsers.missingBefore.length > 0) {
    logSuccess(`Playwright browsers ready: ${browsers.detail}`);
  }
  logStep(`Execution ID ${identity.executionId} (${identity.startTime} ${identity.timezone})`);
  console.log(ORCHESTRATOR_DISCLAIMER);
  const phasePlan = buildOrchestratorPhasePlan({ tests: config.tests });
  logStep('Orchestrator phases (11)');
  console.log(formatOrchestratorPhasesHeader(phasePlan));
  logStep('Universal QA flow (31 conceptual steps → existing stages)');
  console.log(formatUniversalQaFlowHeader());
  console.log(
    'Discovery lifecycle: PUBLIC DISCOVERY → AUTH DETECTION → AUTHENTICATION (if required) → LOGIN VERIFICATION → ' +
      'AUTHENTICATED DISCOVERY → MERGE INVENTORIES — then CLASSIFY/PLAN/GENERATE/EXECUTE/ANALYZE/RETEST/COVERAGE/REPORT/QUALITY GATE.'
  );
  console.log(formatQaAllCommandContract());
  console.log(
    'Website intelligence writes execution-plan.json from the merged inventory. If authentication added OBSERVED capabilities, the plan is regenerated before execute stages. Unselected stages are BLOCKED / NOT_EXECUTED with a reason — not silent skips.'
  );
  console.log(
    'Existing child stages still run (including dependencies, content, workflows, collect, and selected opt-in engines). ' +
      'UI performance and JMeter smoke share one liveness command (no --authorize-heavy).'
  );
  const exhaustive = resolveExhaustiveExecutionPolicy(config.pipeline);
  if (exhaustive.enabled) {
    logStep('Exhaustive execution policy');
    console.log(NO_SKIP_POLICY_STATEMENT);
  }
  console.log('');

  if (keepArtifacts) {
    logWarn('Keeping previous run artifacts (--keep-artifacts)');
  } else {
    logStep('Cleaning previous test artifacts and cache');
    const { removed } = cleanTestData();
    logSuccess(
      removed.length === 0
        ? 'No previous run artifacts were present'
        : `Removed ${removed.length} previous artifact path(s)`
    );
  }
  persistExecutionIdentityToOrchestrator(identity);
  applyExecutionIdentityEnv(identity);

  logStep('Browser launch probe (once per browser, before tests)');
  const launchProbe = await probeBrowserLaunches({
    browsers: playwrightBrowsersToInstall(process.env),
    executionId: identity.executionId,
  });
  process.env[BROWSER_LAUNCH_PROBE_ENV] = writeBrowserLaunchProbe(launchProbe);
  for (const row of launchProbe.browsers) {
    if (row.status === 'PASS') logSuccess(`${row.browser} launched (${row.version ?? 'version unknown'}, ${row.durationMs}ms)`);
    else logWarn(`${row.browser} failed to launch — its tests will be NOT_RUN: ${row.reason}`);
  }

  await runSync();

  const url = resolveOrchestratorUrl({
    cliUrl,
    playwrightEnvUrl: process.env.QA_PLAYWRIGHT_BASE_URL,
    envUrl: process.env.QA_WEBSITE_URL,
    lastTargetUrl: readLastTargetUrl(),
    websiteUrl: config.urls.website,
    playwrightBaseUrl: config.playwright.baseURL,
    existingSeed: readExistingSeedUrl(),
  });
  // Env vars or a stale discovery seed can still carry a malformed target; stop before any stage runs.
  const invalidResolvedUrl = url ? describeInvalidWebsiteUrl(url) : null;
  if (invalidResolvedUrl) {
    logError(`${invalidResolvedUrl}\nqa:all stopped before running stages. Pass a valid --url "https://your-site.com/".`);
    process.exit(1);
  }

  let fixtureClose: (() => Promise<void>) | null = null;
  let effectiveUrl = url;

  if (isLoopbackUrl(url)) {
    const fixture = await ensureLoopbackFixtureForUrl(url, { persist: false });
    fixtureClose = fixture.close;
    effectiveUrl = fixture.effectiveUrl;
    if (!fixture.started && !fixture.close) {
      logWarn(
        `Fixture port ${new URL(fixture.effectiveUrl).port || '4173'} already in use — reusing responding site`
      );
    }
  }

  identity.baseUrl = effectiveUrl;
  persistExecutionIdentityToOrchestrator(identity);
  Object.assign(process.env, websiteTargetEnv(effectiveUrl));

  const ctx = buildContext(effectiveUrl, failFast, extraArgs);
  const stages = buildStages({ tests: config.tests });
  const results: StageResult[] = [];
  const env = stageEnv(effectiveUrl, identity);
  const envCreds = credentialsFromEnv(env);
  if (envCreds) {
    env.QA_USERNAME = envCreds.username;
    env.QA_PASSWORD = envCreds.password;
  }
  const passthroughArgs = extraArgs.filter(
    (arg) =>
      arg !== '--' &&
      arg !== '--url' &&
      !arg.startsWith('--url=') &&
      !arg.startsWith('--max-pages') &&
      arg !== '--fail-fast' &&
      arg !== '--keep-artifacts'
  );

  let stageIndex = 0;
  let haltExecutionAfterFailFast = false;
  try {
    while (stageIndex < stages.length) {
    const stage = stages[stageIndex];

    if (
      haltExecutionAfterFailFast &&
      isExecutionStage(stage.key) &&
      !isPipelineTailStageKey(stage.key)
    ) {
      results.push(
        skippedResult(stage, '--fail-fast halted remaining execution stages; pipeline tail still runs')
      );
      writeOrchestratorArtifacts({ url: effectiveUrl, failFast, results });
      stageIndex += 1;
      continue;
    }

    const skipReason = safeSkipReason(stage, ctx);
    if (stage.key === 'retest' && isFastMode()) {
      recordFastRetestNotTested({ stage, results, url: effectiveUrl, failFast });
      stageIndex += 1;
      continue;
    }
    if (skipReason) {
      results.push(skippedResult(stage, skipReason));
      writeOrchestratorArtifacts({ url: effectiveUrl, failFast, results });
      stageIndex += 1;
      continue;
    }

    if (isExecutionStage(stage.key)) {
      const gate = executionGate(results);
      if (!gate.ok) {
        results.push(skippedResult(stage, gate.reason));
        writeOrchestratorArtifacts({ url: effectiveUrl, failFast, results });
        stageIndex += 1;
        continue;
      }
    }

    if (stage.key === 'collect') {
      results.push(collectStageResult(stage));
      writeOrchestratorArtifacts({ url: effectiveUrl, failFast, results });
      stageIndex += 1;
      continue;
    }

    // Stages sharing a parallelGroup with the ones immediately after them
    // run concurrently — e.g. security/seo/content are all page-fetch based
    // with no shared browser/JVM resource. Each stage in the group still
    // gets its own skip/execution-gate check before being included.
    if (stage.parallelGroup) {
      const groupEnd = stages.findIndex(
        (candidate, idx) => idx > stageIndex && candidate.parallelGroup !== stage.parallelGroup
      );
      const groupStages = stages.slice(stageIndex, groupEnd === -1 ? stages.length : groupEnd);

      const runnable: StageDefinition[] = [];
      for (const groupStage of groupStages) {
        const groupSkipReason = safeSkipReason(groupStage, ctx);
        if (groupSkipReason) {
          results.push(skippedResult(groupStage, groupSkipReason));
          continue;
        }
        if (isExecutionStage(groupStage.key)) {
          const gate = executionGate(results);
          if (!gate.ok) {
            results.push(skippedResult(groupStage, gate.reason));
            continue;
          }
        }
        runnable.push(groupStage);
      }
      writeOrchestratorArtifacts({ url: effectiveUrl, failFast, results });

      if (runnable.length > 0) {
        logStep(`Running ${runnable.length} stage(s) concurrently (${stage.parallelGroup})`);
        const batchResults = await Promise.all(
          runnable.map((groupStage) =>
            runChildStageAsync(groupStage, childArgs(groupStage, passthroughArgs, extraArgs, effectiveUrl), {
              env: childEnv(groupStage, env),
            })
          )
        );
        for (const result of batchResults) results.push(result);
        writeOrchestratorArtifacts({ url: effectiveUrl, failFast, results });

        if (failFast) {
          const failed = batchResults.find((result) => failsFast(result.status));
          if (failed) {
            logError(
              `--fail-fast set; halting remaining execution stages after ${failed.name} — collect, coverage, and reports still run`
            );
            haltExecutionAfterFailFast = true;
          }
        }
      }

      stageIndex = groupEnd === -1 ? stages.length : groupEnd;
      continue;
    }

    const result = await runChildStage(stage, childArgs(stage, passthroughArgs, extraArgs, effectiveUrl), {
      env: childEnv(stage, env),
    });
    results.push(result);
    writeOrchestratorArtifacts({ url: effectiveUrl, failFast, results });
    discardPlanIfIntelligenceDidNotComplete(result);

    if (stage.key === 'discovery' && result.status !== 'NOT_EXECUTED') {
      const authRecord = readAuthenticationOrchestration();
      if (authRecord) {
        applyAuthenticationOrchestrationToEnv(authRecord, env);
        logStep('Authentication orchestration (qa:all integration)');
        console.log(formatAuthenticationOrchestrationBanner(authRecord));
      }
    }

    const isReporting = (REPORTING_STAGE_KEYS as readonly string[]).includes(stage.key);
    const isTail = isPipelineTailStageKey(stage.key);
    if (failFast && failsFast(result.status) && !isReporting && !isTail) {
      logError(
        `--fail-fast set; halting remaining execution stages after ${stage.name} — collect, coverage, and reports still run`
      );
      haltExecutionAfterFailFast = true;
    }

    stageIndex += 1;
  }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logError(`Orchestrator loop error: ${message}. Pipeline tail (through final report) still runs.`);
  }

  try {
    await ensurePipelineTailStages({
      stages,
      results,
      ctx,
      passthroughArgs,
      extraArgs,
      env,
      effectiveUrl,
      failFast,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logError(`Pipeline tail could not finish: ${message}. Orchestrator summary and quality gate still print.`);
  }

  const summary = collectResults({
    url: effectiveUrl,
    failFast,
    results,
    tests: config.tests,
    phasePlan,
    selection: phasePlan.selection,
  });
  const qualityGate = determineQualityGate({
    required: collectSuiteRollup(results).lines,
    qualityChecks: loadQualityChecksForGate(),
  });
  const rollup = applyQualityGateToRollup(collectSuiteRollup(results), qualityGate);

  let historyFolder = identity.folderPath;
  try {
    const archived = archiveToHistory({
      identity,
      endedAt: new Date(),
      overallStatus: qualityGate.status,
    });
    historyFolder = archived.folderPath;
    logSuccess(`History folder: ${archived.folderPath}`);
    logSuccess(`Execution metadata: ${archived.metadataPath}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logError(`History archive failed: ${message}. MASTER-QA-REPORT still uses the current-run folder.`);
  }

  logStep('MASTER-QA-REPORT');
  try {
    const master = generateMasterQaReport({
      identity,
      folderPath: historyFolder,
    });
    logSuccess(`MASTER-QA-REPORT.html: ${master.htmlPath}`);
    logSuccess(`MASTER-QA-REPORT.json: ${master.jsonPath}`);
    await writePdfBesideHtml(master.htmlPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logError(`MASTER-QA-REPORT was not written: ${message}. Quality gate and stage summary still print.`);
  }

  try {
    const reconciled = writeReconciledOrchestratorSummary({ expectedStages: stages });
    logSuccess(
      `Reconciled orchestrator summary: ${PATHS.orchestratorReconciledSummary} (${reconciled.stages.length}/${reconciled.staleness.expectedStageCount} stages)`
    );
    if (reconciled.staleness.partial || reconciled.staleness.stale) {
      logWarn(reconciled.staleness.note);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logWarn(`Reconciled orchestrator summary was not written: ${message}`);
  }

  logStep('Website intelligence (type → applicable modules → not tested)');
  try {
    console.log(
      formatQaAllIntelligenceBriefing({
        classification: readJsonIfExists<SiteClassification>(PATHS.siteClassificationFile),
        plan: readJsonIfExists<QaStrategyPlan>(PATHS.executionPlanFile),
        stages: results,
      })
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logWarn(`Intelligence briefing was not printed: ${message}. Classification was not invented.`);
  }

  logStep('Quality gate');
  console.log(formatQualityGateBanner(qualityGate));

  logStep('Orchestrator summary');
  console.log(`URL:     ${summary.url}`);
  console.log(`Execution: ${identity.executionId}`);
  console.log(`Overall: ${summary.overallStatus}`);
  if (summary.passed.length > 0) {
    console.log(`Passed:  ${summary.passed.join(', ')}`);
  }
  if (summary.failed.length > 0) {
    logError(`Failed:  ${summary.failed.join(', ')}`);
  }
  if (summary.notExecuted.length > 0) {
    logWarn(`Not executed: ${summary.notExecuted.join(', ')}`);
  }
  if (!summary.orderingValid) {
    logError(`Stage ordering violated: ${summary.orderingViolations.join('; ')}`);
  }
  logSuccess(`Stage report: ${path.join(PATHS.reports.orchestrator, 'stages.md')}`);
  logSuccess(`Universal QA flow: ${PATHS.orchestratorUniversalFlow}`);
  logSuccess(`Quality gate: ${PATHS.orchestratorQualityGate}`);
  console.log(rollup.banner);

  recordRunHistory();

  if (fixtureClose) {
    await fixtureClose();
  }

  process.exit(summary.exitCode);
}

main().catch(async (error: unknown) => {
  console.error(error);
  logError('qa:all exited before normal completion — check reports/summary/ and reports/history/ for partial artifacts.');
  process.exit(1);
});
