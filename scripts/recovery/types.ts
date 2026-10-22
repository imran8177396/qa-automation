export type RecoveryStrategy =
  | 'none'
  | 'propose-selector'
  | 'retry-readonly'
  | 'relaunch-browser'
  | 'reauth-once'
  | 'blocked';

export interface SelectorCandidate {
  locator: string;
  accessibleName: string;
  source: 'role-name' | 'stable-attribute';
}

export interface SelectorProposal {
  status: 'eligible' | 'requires-review' | 'none';
  reason: string;
  candidates: SelectorCandidate[];
  /** Proposals are never written into pages/. */
  applied: false;
}

export type RecoveryConfidence = 'high' | 'medium' | 'low';

export type RecoveryFinalStatus = 'NOT_RETRIED' | 'RECOVERED_AFTER_FAILURE' | 'RECOVERY_FAILED';

export interface RecoveryAttempt {
  index: number;
  strategy: RecoveryStrategy;
  outcome: 'not-run' | 'passed' | 'failed' | 'rejected';
  detail: string;
}

export interface RecoveryPlan {
  failureId: string;
  testId: string;
  observation: string;
  probableCause: string;
  /** Facts taken from the captured error. The cause below is still a hypothesis. */
  facts: string[];
  hypothesis: string;
  confidence: RecoveryConfidence;
  supportingEvidence: string[];
  confirmed: false;
  strategy: RecoveryStrategy;
  reason: string;
  originalStatus: 'FAIL';
  retryAllowed: boolean;
  maxAttempts: 1;
  attempts: RecoveryAttempt[];
  finalStatus: RecoveryFinalStatus;
  selectorProposal: SelectorProposal | null;
}

export interface RecoveryReport {
  generatedAt: string;
  note: string;
  plans: RecoveryPlan[];
}
