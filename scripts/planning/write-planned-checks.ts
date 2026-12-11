import { resolveSafetyConfig, type SafetyConfigResolved } from '../core/safety-policy';
import { readJsonIfExists, writeJson } from '../discovery/write-json';
import {
  isGenerationInventory,
  type GenerationInventory,
  type DiscoveredElementEvidence,
  type LocatorLookup,
  elementLocatorKey,
} from '../discovery/generation-contract';
import { downgradeUnrunnableChecks } from './runnable-guard';
import { buildElementSignatures, dedupeSharedDestinations, dedupeSharedElementChecks } from './shared-element-dedupe';
import type { PageMap } from '../discovery/page-map';
import type { UiInventory } from '../discovery/ui-scan';
import { loadConfig } from '../lib/load-config';
import { PATHS } from '../lib/paths';
import { logError, logStep, logSuccess } from '../lib/logger';
import { writeExplorationFromDisk } from '../exploration/write-scenarios';
import { generateFromInventory, generateUiChecks } from './generate-ui-checks';
import type { PlannedCheck } from './types';

/**
 * Locators the discovery crawl recorded, by elementId. The generation contract carries none, so without them every
 * element check stays REQUIRES_CONFIGURATION. Supplying them alone makes about 4,400 checks runnable (roughly 13,000
 * browser executions), which exceeded a 300-minute e2e stage and lost every result; writePlannedUiChecks therefore
 * also de-duplicates repeated shared elements (about 540 checks remain).
 */
export function loadLocatorsFromUiInventory(): LocatorLookup {
  const ui = readJsonIfExists<UiInventory>(PATHS.uiInventoryFile);
  const map = new Map<string, DiscoveredElementEvidence>();
  for (const element of ui?.elements ?? []) {
    if (typeof element.locator === 'string' && element.locator.trim()) {
      map.set(elementLocatorKey(element.screenId, element.elementId), {
        locator: element.locator,
        locatorCandidates: element.locatorCandidates ?? [],
        href: element.href ?? null,
        attributes: element.attributes,
      });
    }
  }
  return map;
}

/**
 * Public write entry for the discovery-driven UI / scenario inventory.
 * Calls generateUiChecks → buildScenarioInventory (one planning layer).
 *
 * Callers: scripts/discover.ts (qa:all discovery stage), coverage-planning /
 * inventory stages, and scripts/run-qa-test.ts. Execution stays on the existing
 * e2e generated harness — no extra orchestrator stage.
 *
 * Accepts page-map + ui-inventory, or the generation contract inventory.
 * Does not scrape the application again.
 */
export function writePlannedUiChecks(
  pageMap: PageMap,
  ui: UiInventory,
  safety: SafetyConfigResolved
): PlannedCheck[];
export function writePlannedUiChecks(
  inventory: GenerationInventory,
  safety: SafetyConfigResolved
): PlannedCheck[];
export function writePlannedUiChecks(
  pageMapOrInventory: PageMap | GenerationInventory,
  uiOrSafety: UiInventory | SafetyConfigResolved,
  safety?: SafetyConfigResolved
): PlannedCheck[] {
  const fromInventory = isGenerationInventory(pageMapOrInventory);
  const generated = fromInventory
    ? generateFromInventory(pageMapOrInventory, uiOrSafety as SafetyConfigResolved, undefined, loadLocatorsFromUiInventory())
    : generateUiChecks(pageMapOrInventory, uiOrSafety as UiInventory, safety as SafetyConfigResolved);
  // A check the generated spec cannot execute is recorded NOT_TESTED here, never left PLANNED to fail at run time.
  const guarded = downgradeUnrunnableChecks(generated);
  if (guarded.downgraded > 0) {
    logStep(`${guarded.downgraded} planned check(s) had no locator or procedure and were recorded NOT_TESTED (not failures).`);
  }
  // Header / footer / navigation controls repeat on every page: each distinct control is checked once.
  const { checks, deduped } = fromInventory
    ? dedupeSharedElementChecks(guarded.checks, buildElementSignatures(readJsonIfExists<UiInventory>(PATHS.uiInventoryFile)?.elements ?? []))
    : { checks: guarded.checks, deduped: 0 };
  if (deduped > 0) {
    logStep(`${deduped} repeated shared-element check(s) were recorded NOT_TESTED; each control is checked once (not failures).`);
  }
  const byDestination = fromInventory ? dedupeSharedDestinations(checks) : { checks, deduped: 0 };
  if (byDestination.deduped > 0) {
    logStep(`${byDestination.deduped} repeated destination check(s) were recorded NOT_TESTED; each destination is requested once (not failures).`);
  }
  writeJson(PATHS.plannedChecksFile, byDestination.checks);
  writeJson(PATHS.uiChecksFile, byDestination.checks);
  return byDestination.checks;
}

function main(): void {
  logStep('Planning UI checks from current discovery inventories');
  const generationInventory = readJsonIfExists<GenerationInventory>(PATHS.generationInventoryFile);
  if (generationInventory && isGenerationInventory(generationInventory)) {
    const config = loadConfig();
    const checks = writePlannedUiChecks(generationInventory, resolveSafetyConfig(config.safety));
    const planned = checks.filter((check) => check.status === 'PLANNED').length;
    const blocked = checks.filter((check) => check.status === 'BLOCKED').length;
    logSuccess(
      `Wrote ${PATHS.plannedChecksFile} from generation-inventory.json — ${checks.length} total (${planned} runnable, ${blocked} blocked, ${checks.length - planned - blocked} not-tested/requires-configuration)`
    );
    writeExplorationFromDisk();
    return;
  }

  const pageMap = readJsonIfExists<PageMap>(PATHS.pageMapFile);
  const ui = readJsonIfExists<UiInventory>(PATHS.uiInventoryFile);
  if (!pageMap || !ui) {
    logError('Discovery inventories not found. Run `npm run discover -- <url>` first.');
    process.exit(1);
  }
  const config = loadConfig();
  const checks = writePlannedUiChecks(pageMap, ui, resolveSafetyConfig(config.safety));
  const planned = checks.filter((check) => check.status === 'PLANNED').length;
  const blocked = checks.filter((check) => check.status === 'BLOCKED').length;
  logSuccess(
    `Wrote ${PATHS.plannedChecksFile} — ${checks.length} total (${planned} runnable, ${blocked} blocked, ${checks.length - planned - blocked} not-tested/requires-configuration)`
  );
  writeExplorationFromDisk();
}

if (require.main === module) {
  try {
    main();
  } catch (error: unknown) {
    console.error(error);
    process.exit(1);
  }
}
