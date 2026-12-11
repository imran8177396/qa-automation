/**
 * Exploratory scenario contract.
 * Status "generated" means planned and not yet executed — never official coverage.
 * "approved" is set only by a human review of a promotion proposal, never by the generator.
 */

export type ExplorationScenarioStatus =
  | 'generated'
  | 'approved'
  | 'executed'
  | 'passed'
  | 'failed'
  | 'blocked'
  | 'requires-review';

export type ExplorationSafety = 'safe' | 'caution' | 'destructive' | 'unknown';

export type ExplorationActionKind = 'observe' | 'click-link' | 'fill-no-submit';

export type ExplorationExpectationKind = 'evidence' | 'exploratory' | 'blocked';

export interface ExplorationLimits {
  seed: number;
  maxScenarios: number;
  maxDepth: number;
  maxActions: number;
  maxDurationMs: number;
  maxRepeatPerLocator: number;
  allowAuthenticated: boolean;
}

export interface ExplorationAction {
  index: number;
  kind: ExplorationActionKind;
  url: string;
  locator: string | null;
  href?: string | null;
  fillValue?: string;
  sourceFeature: string;
}

export interface ExplorationScenario {
  id: string;
  sourceFeature: string;
  preconditions: string[];
  actions: ExplorationAction[];
  expectedOutcome: {
    kind: ExplorationExpectationKind;
    statement: string;
  };
  safetyLevel: ExplorationSafety;
  prerequisites: string[];
  evidenceRequirements: string[];
  seed: number;
  status: ExplorationScenarioStatus;
  statusReason: string;
}

export interface ExplorationPromotionProposal {
  scenarioId: string;
  reason: string;
  /** Never a path under tests/e2e outside generated/. Review only. */
  targetSuite: 'review-only';
}

export interface ExplorationCatalog {
  generatedAt: string;
  enabled: boolean;
  seed: number;
  limits: ExplorationLimits;
  /** Exploratory rows are never added to official item coverage. */
  officialCoverage: false;
  note: string;
  scenarios: ExplorationScenario[];
  promotionProposals: ExplorationPromotionProposal[];
}

export interface ExplorationResultRow {
  id: string;
  /** Same value as the scenario id. Repeated so a result file stands alone. */
  seed: number;
  status: ExplorationScenarioStatus;
  reason: string;
  /** Action sequence that was attempted. Present for every executed row. */
  actions?: ExplorationAction[];
  failedStepIndex?: number;
  minimizedActions?: ExplorationAction[];
}

export interface ExplorationBuckets {
  /** Produced from inventory and still not executed. Not coverage. */
  generated: number;
  /** Passed or failed evidence runs. Not official item coverage. */
  executed: number;
  /** Human-approved only. The generator never sets this. */
  approved: number;
  blocked: number;
  requiresReview: number;
  passed: number;
  failed: number;
}

export interface ExplorationResults {
  generatedAt: string;
  seed: number;
  officialCoverageExcluded: true;
  counts: Record<ExplorationScenarioStatus, number>;
  rows: ExplorationResultRow[];
}

export const EXPLORATION_STATUSES: ExplorationScenarioStatus[] = [
  'generated',
  'approved',
  'executed',
  'passed',
  'failed',
  'blocked',
  'requires-review',
];
