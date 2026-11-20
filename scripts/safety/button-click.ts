/**
 * When a generated check may press a button on a live site, and what a press must not have done.
 * Pure functions so the rule is unit-tested; the browser side only gathers the facts.
 */

/** Labels that commit, pay, send, remove, sign out or transfer data. A button with one is never pressed. */
export const COMMIT_LABEL =
  /\b(buy|pay|payment|order|confirm|send|subscribe|unsubscribe|delete|remove|cancel|submit|checkout|purchase|log\s?out|sign\s?out|reset|save|upload|download|apply|register|sign\s?up|join)\b/i;

/** Consent buttons legitimately write a cookie or local storage entry; that alone is not a state change to report. */
export const CONSENT_LABEL = /\b(accept|agree|allow|got it|ok|dismiss|close|decline|reject)\b/i;

export interface ButtonFacts {
  label: string;
  /** Explicit type="submit", an input submit, or a type-less button inside a form. */
  isSubmit: boolean;
  insideForm: boolean;
  typeAttribute: string | null;
  href?: string | null;
  pageUrl: string;
}

function siteOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** Why the button must not be pressed, or null when it passes every pre-click rule. */
export function buttonClickBlockReason(facts: ButtonFacts): string | null {
  if (facts.isSubmit || facts.typeAttribute?.toLowerCase() === 'submit') return 'it is a submit button';
  if (facts.insideForm) return 'it is inside a form';
  if (COMMIT_LABEL.test(facts.label)) return `its label "${facts.label.trim().slice(0, 40)}" names a commit or destructive action`;
  if (facts.href && /^(mailto:|tel:)/i.test(facts.href)) return 'it opens a mail or phone handler';
  if (facts.href) {
    const target = siteOf(new URL(facts.href, facts.pageUrl).href);
    if (target !== siteOf(facts.pageUrl)) return 'its destination is on another site';
  }
  return null;
}

export interface ObservedRequest {
  method: string;
  url: string;
}

/** Requests that could write: any method other than GET, HEAD or OPTIONS. */
export function writeRequests(requests: ObservedRequest[]): ObservedRequest[] {
  return requests.filter((request) => !['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase()));
}

export interface StorageSnapshot {
  cookies: string;
  local: string;
}

/** Names what changed between two snapshots. Consent buttons may change storage; every other button may not. */
export function storageChange(before: StorageSnapshot, after: StorageSnapshot, label: string): string | null {
  if (CONSENT_LABEL.test(label)) return null;
  const changed = [before.cookies !== after.cookies ? 'cookies' : '', before.local !== after.local ? 'localStorage' : ''].filter(Boolean);
  return changed.length > 0 ? `${changed.join(' and ')} changed after the click` : null;
}
