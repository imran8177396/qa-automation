import { loadConfig } from './lib/load-config';
import { loadRuntimeEnv } from './lib/load-runtime-env';
import { PATHS } from './lib/paths';
import { logError, logStep, logSuccess, logWarn } from './lib/logger';
import { formatQaAllIntelligenceBriefing } from './intelligence/command-briefing';
import { runIntelligenceEngine, writeIntelligenceArtifacts } from './intelligence/engine';
import { discardUntrustedExecutionPlan } from './intelligence/orchestrator-bridge';
import { INTELLIGENCE_DISCLAIMER } from './intelligence/types';

let wroteThisRunPlan = false;

function main(): void {
  loadRuntimeEnv();
  logStep('Website Intelligence Engine (audit → classify site/pages → strategy)');
  logWarn(INTELLIGENCE_DISCLAIMER);

  const config = loadConfig();
  const enabled = config.intelligence?.enabled !== false;
  const result = runIntelligenceEngine({ enabled });
  writeIntelligenceArtifacts(result);
  wroteThisRunPlan = true;

  console.log(`Status            ${result.status}`);
  console.log(`Completeness      ${result.audit.completeness}`);
  console.log(`Pages classified  ${result.classification.pages.length}`);
  console.log(
    `Refresh           ${result.classificationRefresh.updated ? 'UPDATED' : 'unchanged'} — ${result.classificationRefresh.reason}`
  );
  console.log(
    formatQaAllIntelligenceBriefing({
      classification: result.siteClassification,
      plan: result.executionPlan,
    })
  );
  console.log(
    `Execute stages    ${result.planValidation.selectedStageKeys.join(', ') || '(none)'}`
  );
  console.log(
    `Held-back stages  ${result.planValidation.skippedStages.map((row) => `${row.stageKey}:${row.status}`).join(', ') || '(none)'}`
  );
  logSuccess(`Wrote ${PATHS.reports.intelligence}`);

  if (result.status === 'REQUIRES_CONFIGURATION') {
    logWarn(result.statusReason);
  }
}

try {
  main();
} catch (error: unknown) {
  if (!wroteThisRunPlan) {
    discardUntrustedExecutionPlan();
  }
  logError(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
