/**
 * Professional QA decision rule for classification, planning, and orchestrator skip.
 * Type is never an execution permit. SELECTED is never a test result.
 */
export const QA_DECISION_POLICY =
  'Website classification determines which tests are relevant; discovered capabilities determine which tests are applicable; prerequisites determine whether they can run; safety policies determine whether they are permitted; actual evidence determines the result.';

export const QA_DECISION_LAYERS = [
  'classification',
  'capability',
  'prerequisite',
  'safety',
  'evidence',
] as const;

export type QaDecisionLayer = (typeof QA_DECISION_LAYERS)[number];

export interface DecisionGate {
  relevant: boolean;
  applicable: boolean;
  runnable: boolean;
  permitted: boolean;
  gate: QaDecisionLayer;
}

export function decisionGate(gate: QaDecisionLayer, relevant: boolean, applicable = false): DecisionGate {
  const passed = gate === 'evidence';
  return { relevant, applicable, runnable: passed, permitted: passed, gate };
}

/** Destructive payment/order/reservation rows need OBSERVED capability, not website type. */
export function isTypeOnlyDestructiveSelection(input: {
  safety: string;
  decision: string;
  observedRequiredFeatures: number;
}): boolean {
  return (
    input.decision === 'SELECTED' &&
    input.safety === 'destructive-forbidden' &&
    input.observedRequiredFeatures <= 0
  );
}
