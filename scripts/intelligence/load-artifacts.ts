import { readJsonIfExists } from '../discovery/write-json';
import type { DiscoveryResult } from '../discovery/types';
import type { PageMap } from '../discovery/page-map';
import type { UiInventory } from '../discovery/ui-scan';
import type { InventoryResult } from '../inventory/types';
import type { ApiInventory } from '../discovery/api-observe';
import type { WorkflowInventory } from '../discovery/workflows';
import { PATHS } from '../lib/paths';

export interface PlannedChecksFile {
  generatedAt?: string;
  checks?: unknown[];
}

export interface IntelligenceArtifacts {
  discovery: DiscoveryResult | null;
  pageMap: PageMap | null;
  uiInventory: UiInventory | null;
  inventory: InventoryResult | null;
  plannedChecks: PlannedChecksFile | null;
  apiInventory: ApiInventory | null;
  workflowInventory: WorkflowInventory | null;
}

export const INTELLIGENCE_ARTIFACT_PATHS = {
  discovery: PATHS.discoveryFile,
  pageMap: PATHS.pageMapFile,
  uiInventory: PATHS.uiInventoryFile,
  inventory: PATHS.inventoryFile,
  plannedChecks: PATHS.plannedChecksFile,
  apiInventory: PATHS.apiInventoryFile,
  workflowInventory: PATHS.workflowInventoryFile,
} as const;

/** Reads on-disk discovery artifacts. Missing files stay null — never fabricated. */
export function loadIntelligenceArtifacts(): IntelligenceArtifacts {
  return {
    discovery: readJsonIfExists<DiscoveryResult>(INTELLIGENCE_ARTIFACT_PATHS.discovery),
    pageMap: readJsonIfExists<PageMap>(INTELLIGENCE_ARTIFACT_PATHS.pageMap),
    uiInventory: readJsonIfExists<UiInventory>(INTELLIGENCE_ARTIFACT_PATHS.uiInventory),
    inventory: readJsonIfExists<InventoryResult>(INTELLIGENCE_ARTIFACT_PATHS.inventory),
    plannedChecks: readJsonIfExists<PlannedChecksFile>(INTELLIGENCE_ARTIFACT_PATHS.plannedChecks),
    apiInventory: readJsonIfExists<ApiInventory>(INTELLIGENCE_ARTIFACT_PATHS.apiInventory),
    workflowInventory: readJsonIfExists<WorkflowInventory>(INTELLIGENCE_ARTIFACT_PATHS.workflowInventory),
  };
}

export function emptyIntelligenceArtifacts(): IntelligenceArtifacts {
  return {
    discovery: null,
    pageMap: null,
    uiInventory: null,
    inventory: null,
    plannedChecks: null,
    apiInventory: null,
    workflowInventory: null,
  };
}
