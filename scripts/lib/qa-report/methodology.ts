/** Standard disclaimers, stated once in section 2.0 and referenced from the sections that used to repeat them. */

interface MethodologySource {
  playwright: { engineCaveats: string[] };
  accessibility: { disclaimer: string };
  security: { disclaimer: string };
  content: { disclaimer: string };
  failureAnalysis: { disclaimer: string };
  retest: { disclaimer: string };
}

/** Section 2.0 items. Wording comes from the same model fields the sections used, so no meaning changes. */
export function buildMethodologyItems(model: MethodologySource): string[] {
  const items = [
    model.playwright.engineCaveats.join(' '),
    model.accessibility.disclaimer || 'Automated axe checks are not a WCAG conformance audit.',
    model.security.disclaimer || 'QA-level observation, not a pentest.',
    model.content.disclaimer || 'Business claims are not fact-checked without an authoritative expected value.',
    model.failureAnalysis.disclaimer,
    model.retest.disclaimer,
    'Original test results are preserved without modification; tests are never changed to make them pass.',
  ];
  const seen = new Set<string>();
  return items.map((item) => item.trim()).filter((item) => item && !seen.has(item) && seen.add(item));
}

/** True when a per-browser reason is only the engine caveat that 2.0 now carries. */
export function isEngineCaveatReason(reason: string | undefined): boolean {
  return !reason || /is not iOS Safari/i.test(reason);
}

export const METHODOLOGY_REFERENCE = 'See 2.0 Methodology and limitations.';
