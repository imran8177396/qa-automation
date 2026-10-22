/**
 * Website Intelligence Engine — types only.
 * The engine reads discovery artifacts and plans strategy. It does not crawl,
 * execute suites, invent pages/APIs/credentials, or claim a website passed.
 */

import type { ClassificationRefresh } from './classification-refresh';
import type { PlanValidation } from './orchestrator-bridge';
import type { QaStrategyPlan } from './plan-execution-types';
import type { SiteClassification } from './site-classification-types';

export const INTELLIGENCE_ENGINE_ID = 'website-intelligence';

export const INTELLIGENCE_DISCLAIMER =
  'Website Intelligence audits discovery artifacts and plans test strategy. It does not crawl, execute suites, or claim a website passed.';

export const INTELLIGENCE_LIMITATIONS = [
  'Does not recrawl or invent pages, APIs, or credentials.',
  'Does not execute UI, API, SEO, content, security, or performance suites.',
  'Does not submit forms or click destructive controls.',
  'Missing artifacts are REQUIRES_CONFIGURATION — never fabricated.',
  'Page kinds are evidence labels, not business requirements.',
  'Site types are evidence labels. They do not start QA suites or claim a website passed.',
  'The QA strategy plan selects modules. It does not fabricate test results.',
  'If authenticated discovery adds OBSERVED capabilities, classification and the plan are regenerated before execute stages.',
] as const;

export type ArtifactPresence = 'present' | 'missing';

export interface IntelligenceArtifactRef {
  id: string;
  path: string;
  presence: ArtifactPresence;
}

export type AuditCompleteness = 'COMPLETE' | 'PARTIAL' | 'MISSING';

export type IntelligenceItemStatus =
  | 'RECORDED'
  | 'PARTIAL'
  | 'BLOCKED'
  | 'NOT_TESTED'
  | 'REQUIRES_CONFIGURATION'
  | 'NOT_APPLICABLE';

export interface AuditGap {
  id: string;
  status: IntelligenceItemStatus;
  detail: string;
  target?: string;
}

export interface IntelligenceAuditCounts {
  pages: number;
  routes: number;
  elements: number;
  forms: number;
  links: number;
  gatedPages: number;
  errorPages: number;
  skippedByScope: number;
  truncated: boolean;
}

export interface IntelligenceAudit {
  generatedAt: string;
  seedUrl: string | null;
  completeness: AuditCompleteness;
  completenessReason: string;
  artifacts: IntelligenceArtifactRef[];
  counts: IntelligenceAuditCounts;
  gaps: AuditGap[];
}

export const PAGE_KINDS = [
  'home',
  'login',
  'form',
  'content',
  'listing',
  'error',
  'gated',
  'autoindex',
  'unknown',
] as const;

export type PageKind = (typeof PAGE_KINDS)[number];

export interface ClassifiedPage {
  url: string;
  route: string;
  kind: PageKind;
  access: string | null;
  evidence: string[];
  title: string;
  status: number | null;
}

export interface ClassifiedElement {
  elementId: string;
  page: string;
  type: string;
  risk: string | null;
  visible: boolean;
  interactive: boolean;
  locatorStable: boolean | null;
}

export type KindCounts = Record<PageKind, number>;

export interface IntelligenceClassification {
  generatedAt: string;
  pages: ClassifiedPage[];
  elements: ClassifiedElement[];
  byKind: KindCounts;
}

export type StrategyAction =
  | 'PLANNED'
  | 'NOT_TESTED'
  | 'BLOCKED'
  | 'REQUIRES_CONFIGURATION'
  | 'NOT_APPLICABLE';

export interface StrategyItem {
  id: string;
  page: string;
  pageKind: PageKind;
  suite: string;
  npmScript: string | null;
  action: StrategyAction;
  reason: string;
  destructive: boolean;
}

export interface IntelligenceStrategy {
  generatedAt: string;
  items: StrategyItem[];
  plannedCount: number;
  blockedCount: number;
  notTestedCount: number;
  requiresConfigurationCount: number;
  notApplicableCount: number;
}

export type IntelligenceEngineStatus =
  | 'PASS'
  | 'REQUIRES_CONFIGURATION'
  | 'NOT_TESTED'
  | 'BLOCKED';

export interface IntelligenceResult {
  generatedAt: string;
  engine: typeof INTELLIGENCE_ENGINE_ID;
  disclaimer: string;
  limitations: string[];
  enabled: boolean;
  status: IntelligenceEngineStatus;
  statusReason: string;
  audit: IntelligenceAudit;
  classification: IntelligenceClassification;
  siteClassification: SiteClassification;
  classificationRefresh: ClassificationRefresh;
  executionPlan: QaStrategyPlan;
  planValidation: PlanValidation;
  strategy: IntelligenceStrategy;
}
