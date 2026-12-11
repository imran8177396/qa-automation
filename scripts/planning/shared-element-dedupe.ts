import type { UiElementRecord } from '../discovery/ui-scan';
import { elementLocatorKey } from '../discovery/generation-contract';
import type { PlannedCheck } from './types';

/** screen + elementId -> signature of the control itself, independent of the page it was found on. */
export type ElementSignatures = ReadonlyMap<string, string>;

/**
 * What makes two discovered elements the same control: type, locator, accessible name, input type, constraints and
 * href. Constraints are included so two inputs that share a locator but differ in min/max/required are not merged.
 */
export function elementSignature(element: UiElementRecord): string {
  return [
    element.elementType,
    element.locator,
    element.accessibleName,
    element.inputType,
    element.required,
    element.min,
    element.max,
    element.minLength,
    element.maxLength,
    element.href,
  ].join('|');
}

export function buildElementSignatures(elements: readonly UiElementRecord[]): ElementSignatures {
  const map = new Map<string, string>();
  for (const element of elements) {
    if (typeof element.locator === 'string' && element.locator.trim()) {
      map.set(elementLocatorKey(element.screenId, element.elementId), elementSignature(element));
    }
  }
  return map;
}

/** "Search — edge-empty" and the same control on another page share the case part after the label. */
function caseOf(title: string): string {
  return title.replace(/^.*? — /, '');
}

export interface DedupeResult {
  checks: PlannedCheck[];
  /** Runnable checks turned into NOT_TESTED because the same control is checked once elsewhere. */
  deduped: number;
}

/**
 * Header, footer and navigation controls repeat on every page. Run each distinct (kind, case, control) once: the first
 * PLANNED occurrence stays PLANNED and every repeat is recorded NOT_TESTED with the id of the check that covers it.
 * A repeat is never counted as a pass. Checks without a recorded element signature are left untouched.
 */
export function dedupeSharedElementChecks(checks: PlannedCheck[], signatures: ElementSignatures): DedupeResult {
  const firstSeen = new Map<string, PlannedCheck>();
  let deduped = 0;
  const out = checks.map((check) => {
    if (check.status !== 'PLANNED' || !check.targetElementId) return check;
    const signature = signatures.get(elementLocatorKey(check.screenId, check.targetElementId));
    if (!signature) return check;
    const key = `${check.kind}#${caseOf(check.title)}#${signature}`;
    const covering = firstSeen.get(key);
    if (!covering) {
      firstSeen.set(key, check);
      return check;
    }
    deduped += 1;
    return {
      ...check,
      status: 'NOT_TESTED' as const,
      action: 'none' as const,
      reason: `NOT_TESTED: shared element — covered by ${covering.id} on ${covering.targetUrl}. The same control appears on other pages and is checked once. Not a product failure and not a pass.`,
    };
  });
  return { checks: out, deduped };
}

/** Destination checks ask the same question of a URL however many links point at it: ask once per destination. */
const DESTINATION_DEDUPE_KINDS: ReadonlySet<string> = new Set(['navigation', 'broken-link']);

export function dedupeSharedDestinations(checks: PlannedCheck[]): DedupeResult {
  const firstSeen = new Map<string, PlannedCheck>();
  let deduped = 0;
  const out = checks.map((check) => {
    const href = check.expect?.href;
    if (check.status !== 'PLANNED' || !href || !DESTINATION_DEDUPE_KINDS.has(check.kind)) return check;
    const key = `${check.kind}#${href}`;
    const covering = firstSeen.get(key);
    if (!covering) {
      firstSeen.set(key, check);
      return check;
    }
    deduped += 1;
    return {
      ...check,
      status: 'NOT_TESTED' as const,
      action: 'none' as const,
      reason: `NOT_TESTED: destination ${href} is already checked by ${covering.id}. Several links point at it and it is requested once. Not a product failure and not a pass.`,
    };
  });
  return { checks: out, deduped };
}
