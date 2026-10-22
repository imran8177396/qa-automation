export type VisualBaselineOutcome = 'PASS' | 'FAIL' | 'BASELINE_MISSING' | 'NEEDS_REVIEW';

/**
 * Missing baselines are not release failures unless the project policy says so.
 * A comparison result is recorded only when a baseline was actually compared.
 */
export function classifyVisualBaseline(input: {
  compared: boolean;
  baselinePresent: boolean;
  matched: boolean | null;
  requireMissingBaseline: boolean;
}): { outcome: VisualBaselineOutcome; releaseFailure: boolean; reason: string } {
  if (!input.compared || input.matched == null) {
    return {
      outcome: 'NEEDS_REVIEW',
      releaseFailure: false,
      reason: 'Comparison evidence was not available. No pixel result was invented.',
    };
  }
  if (!input.baselinePresent) {
    return {
      outcome: 'BASELINE_MISSING',
      releaseFailure: input.requireMissingBaseline,
      reason: input.requireMissingBaseline
        ? 'No approved baseline was present and visual.requireMissingBaseline is true.'
        : 'No approved baseline was present. This is BASELINE_MISSING, not a product mismatch.',
    };
  }
  if (input.matched) {
    return {
      outcome: 'PASS',
      releaseFailure: false,
      reason: 'The captured screenshot matched the approved baseline.',
    };
  }
  return {
    outcome: 'FAIL',
    releaseFailure: true,
    reason: 'The captured screenshot did not match the approved baseline.',
  };
}
