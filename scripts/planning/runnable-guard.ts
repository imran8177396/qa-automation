import type { CheckKind, PlannedCheck } from './types';

/**
 * A check must never be PLANNED when the generated spec cannot run it: the spec would throw "missing locator" and the
 * run would report a tooling gap as a failure. Those checks are recorded NOT_TESTED with the reason instead.
 *
 * The kinds below mirror tests/e2e/generated/discovery-checks.spec.ts, where each throws when `expect.locator` is
 * absent. page-sanity and broken-link do not need one.
 */
export const LOCATOR_REQUIRED_KINDS: ReadonlySet<CheckKind> = new Set<CheckKind>([
  'visibility',
  'form-presence',
  'enabled-state',
  'editability',
  'required-state',
  'required-validation',
  'empty-input',
  'form-boundary',
  'accessible-name',
  'keyboard-focus',
  'security-observation',
  'valid-input',
  'whitespace-input',
  'long-input',
  'unicode-input',
  'special-characters',
  'boundary-values',
  'invalid-input',
  'validation-state',
  'error-recovery',
  'link-href',
  'click-link',
  'click-button',
  'select-options',
  'select-change',
  'toggle-state',
] as CheckKind[]);

export function unrunnableReason(check: PlannedCheck): string | null {
  if (check.status !== 'PLANNED') return null;
  const kind = check.kind;
  if (LOCATOR_REQUIRED_KINDS.has(kind) && !(check.expect?.locator ?? '').trim()) {
    return 'the discovery inventory has no stable locator for this element, so the check cannot target it';
  }
  if (kind === 'accessible-name' && check.expect?.accessibleName == null) {
    return 'no accessible name was recorded to compare against';
  }
  if (kind === 'security-observation' && check.expect?.inputType !== 'password') {
    return 'no executable observation procedure exists for this control';
  }
  return null;
}

export interface GuardResult {
  checks: PlannedCheck[];
  /** Checks moved from PLANNED to NOT_TESTED. */
  downgraded: number;
}

/** Moves every PLANNED check the spec cannot execute to NOT_TESTED. Other checks are returned untouched. */
export function downgradeUnrunnableChecks(checks: PlannedCheck[]): GuardResult {
  let downgraded = 0;
  const result = checks.map((check) => {
    const reason = unrunnableReason(check);
    if (!reason) return check;
    downgraded += 1;
    return {
      ...check,
      status: 'NOT_TESTED' as const,
      action: 'none' as const,
      reason: `NOT_TESTED: ${reason}. This is a planning gap, not a product failure.`,
    };
  });
  return { checks: result, downgraded };
}
