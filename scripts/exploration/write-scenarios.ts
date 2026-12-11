import { readJsonIfExists, writeJson } from '../discovery/write-json';
import type { PageMap } from '../discovery/page-map';
import type { UiInventory } from '../discovery/ui-scan';
import type { WorkflowInventory } from '../discovery/workflows';
import { loadConfig } from '../lib/load-config';
import { logStep, logSuccess, logWarn } from '../lib/logger';
import { PATHS } from '../lib/paths';
import { readAuthenticationOrchestration } from '../orchestrator/authentication-integration';
import { generateExplorationCatalog } from './generate';
import type { ExplorationCatalog } from './types';

export function writeExplorationFromInventories(input: {
  pageMap: PageMap;
  ui: UiInventory;
  workflows?: WorkflowInventory | null;
}): ExplorationCatalog {
  const config = loadConfig();
  const catalog = generateExplorationCatalog({
    pageMap: input.pageMap,
    elements: input.ui.elements,
    workflows: input.workflows,
    config,
    orchestration: readAuthenticationOrchestration(),
  });
  writeJson(PATHS.exploratoryScenariosFile, catalog);
  writeJson(PATHS.explorationPromotionsFile, {
    generatedAt: catalog.generatedAt,
    officialCoverage: false,
    note: 'Review only. Do not copy these into hand-written regression specs automatically.',
    proposals: catalog.promotionProposals,
  });
  return catalog;
}

export function writeExplorationFromDisk(): ExplorationCatalog | null {
  const pageMap = readJsonIfExists<PageMap>(PATHS.pageMapFile);
  const ui = readJsonIfExists<UiInventory>(PATHS.uiInventoryFile);
  if (!pageMap || !ui) {
    logWarn('Exploration catalog skipped — page map or UI inventory is missing.');
    return null;
  }
  const workflows = readJsonIfExists<WorkflowInventory>(PATHS.workflowInventoryFile);
  logStep('Planning bounded exploratory scenarios from discovery evidence');
  const catalog = writeExplorationFromInventories({ pageMap, ui, workflows });
  const executable = catalog.scenarios.filter((row) => row.status === 'generated').length;
  logSuccess(
    `Exploratory catalog ${PATHS.exploratoryScenariosFile} — ${catalog.scenarios.length} scenario(s), ${executable} generated (not coverage until executed)`
  );
  return catalog;
}
