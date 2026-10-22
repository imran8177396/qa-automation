import { authorize, classify, resolveSafetyConfig, type SafetyConfigResolved } from '../core/safety-policy';
import type { PageMap } from '../discovery/page-map';
import type { UiElementRecord } from '../discovery/ui-scan';
import type { WorkflowInventory } from '../discovery/workflows';
import type { AuthenticationOrchestrationRecord } from '../orchestrator/authentication-integration';
import type { QaConfig } from '../types';
import type { ExplorationSafety } from './types';

export interface ModelEdge {
  fromUrl: string;
  toUrl: string;
  locator: string;
  href: string;
  sourceFeature: string;
  safety: ExplorationSafety;
  executable: boolean;
  blockReason: string | null;
  authenticated: boolean;
}

export interface ModelNegative {
  url: string;
  locator: string;
  sourceFeature: string;
  fillValue: string;
  safety: ExplorationSafety;
  executable: boolean;
  blockReason: string | null;
  statement: string;
  authenticated: boolean;
}

export interface ExplorationModel {
  seedUrl: string;
  scopeHost: string;
  edges: ModelEdge[];
  negatives: ModelNegative[];
  blockedWorkflows: Array<{ id: string; reason: string }>;
  invariants: string[];
}

const DESTRUCTIVE_HREF = /[?&](action|do|cmd)=(delete|remove|cancel|deactivate)/i;

function hostOf(url: string): string | null {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return null;
  }
}

function sameHost(url: string, scopeHost: string): boolean {
  const host = hostOf(url);
  return host !== null && host === scopeHost.toLowerCase();
}

function safetyOf(
  element: UiElementRecord,
  safety: SafetyConfigResolved
): ExplorationSafety {
  const label = classify(
    {
      text: element.accessibleName ?? element.label ?? undefined,
      href: element.href ?? undefined,
      formMethod: element.formMethod ?? undefined,
      pageUrl: element.page,
      selector: element.locator ?? undefined,
    },
    safety
  );
  if (element.isSubmit) return 'destructive';
  if (element.href && DESTRUCTIVE_HREF.test(element.href)) return 'destructive';
  if (label === 'destructive') return 'destructive';
  if (label === 'caution') return 'caution';
  if (label === 'unknown') return 'unknown';
  return 'safe';
}

function isAuthenticatedSurface(element: UiElementRecord, pageMap: PageMap): boolean {
  if (element.authentication === 'AUTHENTICATED') return true;
  const page = pageMap.pages.find((row) => row.url === element.page);
  return page?.access === 'gated' || page?.access === 'authenticated' || page?.authentication === 'AUTHENTICATED';
}

export function buildExplorationModel(input: {
  pageMap: PageMap;
  elements: UiElementRecord[];
  workflows?: WorkflowInventory | null;
  config: QaConfig;
  orchestration?: AuthenticationOrchestrationRecord | null;
}): ExplorationModel {
  const safety = resolveSafetyConfig(input.config.safety);
  const scopeHost = input.pageMap.scopeHost;
  const known = new Set(input.pageMap.pages.map((page) => page.url));
  const protectedBlocked =
    !input.orchestration ||
    input.orchestration.protectedTesting.status !== 'ENABLED' ||
    input.orchestration.manualAuthenticationRequired === true;
  const allowAuthenticated = input.config.exploration?.allowAuthenticated === true;

  const edges: ModelEdge[] = [];
  for (const element of input.elements) {
    if (!element.href || !element.locator || element.locatorStable === false) continue;
    if (!element.visible) continue;
    const target = input.pageMap.navigation.find(
      (nav) => nav.from === element.page && nav.to === element.href && nav.inScope
    );
    const toUrl = element.href;
    if (!target || !sameHost(toUrl, scopeHost) || !known.has(toUrl)) continue;
    const safetyLevel = safetyOf(element, safety);
    const authenticated = isAuthenticatedSurface(element, input.pageMap);
    let executable = true;
    let blockReason: string | null = null;
    if (!authorize({ kind: 'click-link', isSubmitControl: element.isSubmit === true })) {
      executable = false;
      blockReason = 'Link action is not authorized.';
    }
    if (element.isSubmit || safetyLevel === 'destructive') {
      executable = false;
      blockReason = 'Destructive or submit control is not authorized for exploration.';
    } else if (safetyLevel === 'unknown' || safetyLevel === 'caution') {
      executable = false;
      blockReason = `Safety classification is ${safetyLevel}. Exploration will not execute it.`;
    }
    if (authenticated && (protectedBlocked || !allowAuthenticated)) {
      executable = false;
      blockReason = input.orchestration?.manualAuthenticationRequired
        ? 'Manual authentication step required.'
        : 'Protected route is not enabled for this run.';
    }
    edges.push({
      fromUrl: element.page,
      toUrl,
      locator: element.locator,
      href: element.href,
      sourceFeature: element.elementId,
      safety: safetyLevel === 'destructive' ? 'destructive' : safetyLevel,
      executable,
      blockReason,
      authenticated,
    });
  }

  const negatives: ModelNegative[] = [];
  for (const element of input.elements) {
    if (!element.locator || element.locatorStable === false || !element.visible) continue;
    if (!element.required) continue;
    const type = (element.inputType ?? '').toLowerCase();
    const textLike = type === '' || type === 'text' || type === 'email' || type === 'password' || type === 'search';
    if (!textLike) continue;
    if (element.isSubmit) continue;
    if (!authorize({ kind: 'fill-field' })) continue;
    const safetyLevel = safetyOf(element, safety);
    const authenticated = isAuthenticatedSurface(element, input.pageMap);
    let executable = safetyLevel === 'safe';
    let blockReason: string | null = executable ? null : `Safety classification is ${safetyLevel}.`;
    if (authenticated && (protectedBlocked || !allowAuthenticated)) {
      executable = false;
      blockReason = 'Protected field is not enabled for this run.';
    }
    negatives.push({
      url: element.page,
      locator: element.locator,
      sourceFeature: element.elementId,
      fillValue: '',
      safety: safetyLevel,
      executable,
      blockReason,
      statement: 'Required field stays invalid after an empty fill with no submit.',
      authenticated,
    });
  }

  const blockedWorkflows = (input.workflows?.workflows ?? [])
    .filter((row) => row.kind === 'form-submit')
    .map((row) => ({
      id: row.id,
      reason: 'Form-submit workflow was observed. Exploration does not submit forms.',
    }));

  const invariants = (input.config.content?.expectedValues ?? [])
    .filter((row) => row.expected.trim() && row.claim.trim())
    .map((row) => `${row.claim} = ${row.expected}`);

  return {
    seedUrl: input.pageMap.seedUrl,
    scopeHost,
    edges,
    negatives,
    blockedWorkflows,
    invariants,
  };
}
