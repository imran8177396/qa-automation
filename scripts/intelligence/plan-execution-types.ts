import type { QaDecisionLayer } from './decision-policy';
import type { EvidenceStatus, SiteClassification, SiteType } from './site-classification-types';

export const QA_STRATEGY_PLAN_SCHEMA = 'qa-strategy-plan/v1';
export const QA_STRATEGY_PLAN_VERSION = 1;

export const MODULE_DECISIONS = [
  'SELECTED',
  'NOT_APPLICABLE',
  'NOT_TESTED',
  'BLOCKED',
  'REQUIRES_CONFIGURATION',
] as const;

export type ModuleDecision = (typeof MODULE_DECISIONS)[number];
export type ModuleKind = 'baseline' | 'conditional';
export type RiskLevel = 'low' | 'medium' | 'high';
export type SafetyMode = 'read-only' | 'authorize-heavy' | 'destructive-forbidden';
export type PrerequisiteStatus = 'MET' | 'MISSING' | 'NOT_TESTED';

export interface FeatureRequirement {
  feature: string;
  /** Feature must have this status for the module to stay applicable. */
  status: EvidenceStatus;
}

export interface CapabilityModuleDefinition {
  id: string;
  purpose: string;
  kind: ModuleKind;
  capabilities: string[];
  prerequisites: string[];
  requiredConfiguration: string[];
  riskLevel: RiskLevel;
  safety: SafetyMode;
  applicableTypes: SiteType[] | '*';
  requiredFeatures: FeatureRequirement[];
  contradictingFeatures: FeatureRequirement[];
  executionDependencies: string[];
  npmScript: string | null;
  stageKey: string | null;
  outputContract: string;
  implemented: boolean;
}

export interface PrerequisiteCheck {
  id: string;
  status: PrerequisiteStatus;
  detail: string;
}

export interface ModulePlanDecision {
  id: string;
  purpose: string;
  kind: ModuleKind;
  decision: ModuleDecision;
  reason: string;
  evidenceRefs: string[];
  prerequisites: PrerequisiteCheck[];
  npmScript: string | null;
  stageKey: string | null;
  riskLevel: RiskLevel;
  safety: SafetyMode;
  outputContract: string;
  implemented: boolean;
  relevant?: boolean;
  applicable?: boolean;
  runnable?: boolean;
  permitted?: boolean;
  gate?: QaDecisionLayer;
}

export interface QaStrategyPlan {
  schema: typeof QA_STRATEGY_PLAN_SCHEMA;
  version: typeof QA_STRATEGY_PLAN_VERSION;
  generatedAt: string;
  classification: {
    primaryType: SiteType;
    secondaryTypes: SiteType[];
    confidence: number;
    confidenceBand: SiteClassification['confidenceBand'];
    completeness: SiteClassification['completeness'];
  };
  selected: ModulePlanDecision[];
  notApplicable: ModulePlanDecision[];
  notTested: ModulePlanDecision[];
  blocked: ModulePlanDecision[];
  requiresConfiguration: ModulePlanDecision[];
  decisions: ModulePlanDecision[];
  executionOrder: string[];
  safetyRestrictions: string[];
  unresolvedUncertainties: string[];
  note: string;
}
