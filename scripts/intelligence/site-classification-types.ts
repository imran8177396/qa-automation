/**
 * Website-level classification schema (v1).
 * Page kinds stay in types.ts. This file is the site-type contract only.
 */

export const SITE_CLASSIFICATION_SCHEMA = 'website-classification/v1';
export const SITE_CLASSIFICATION_VERSION = 1;

export const SITE_TYPES = [
  'ECOMMERCE',
  'CORPORATE_INFORMATIONAL',
  'SAAS_WEB_APPLICATION',
  'MARKETPLACE',
  'BOOKING_RESERVATION',
  'BLOG_PUBLISHING',
  'EDUCATION_LMS',
  'COMMUNITY_FORUM',
  'DIRECTORY_LISTING',
  'FINANCIAL_TRANSACTIONAL',
  'HEALTHCARE_PORTAL',
  'GOVERNMENT_PUBLIC_SERVICE',
  'PORTFOLIO',
  'GENERIC_WEB_APPLICATION',
  'HYBRID',
  'UNKNOWN',
] as const;

export type SiteType = (typeof SITE_TYPES)[number];

export const EVIDENCE_STATUSES = ['OBSERVED', 'INFERRED', 'NOT_FOUND', 'UNKNOWN', 'NOT_TESTED'] as const;
export type EvidenceStatus = (typeof EVIDENCE_STATUSES)[number];

export type ConfidenceBand = 'high' | 'medium' | 'low' | 'none';

export interface ClassificationEvidence {
  id: string;
  feature: string;
  status: EvidenceStatus;
  detail: string;
  sources: string[];
}

export interface TypeScore {
  type: Exclude<SiteType, 'HYBRID' | 'UNKNOWN'>;
  score: number;
  observedGroups: number;
  inferredGroups: number;
  evidenceIds: string[];
  reason: string;
}

export interface SiteClassification {
  schema: typeof SITE_CLASSIFICATION_SCHEMA;
  version: typeof SITE_CLASSIFICATION_VERSION;
  generatedAt: string;
  seedUrl: string | null;
  method: 'deterministic-rules';
  aiUsed: boolean;
  aiStatus: EvidenceStatus;
  primaryType: SiteType;
  secondaryTypes: SiteType[];
  confidence: number;
  confidenceBand: ConfidenceBand;
  alternatives: TypeScore[];
  features: ClassificationEvidence[];
  uncertainty: string[];
  limitations: string[];
  completeness: 'COMPLETE' | 'PARTIAL' | 'MISSING';
}

export function observedFeatureNames(classification: SiteClassification | null | undefined): string[] {
  return (classification?.features ?? []).filter((row) => row.status === 'OBSERVED').map((row) => row.feature);
}

export const SITE_CLASSIFICATION_LIMITATIONS = [
  'Classification uses discovery artifacts only. It does not recrawl or start QA suites.',
  'Domain name and homepage title alone never decide the primary type.',
  'A keyword is INFERRED at most and is never sufficient by itself.',
  'A checkout page does not prove payment processing is active.',
  'A login page does not prove the whole site requires authentication.',
  'Website type is not an execution permit. Discovered capabilities, prerequisites, safety, and evidence decide what runs and what the result is.',
  'Works without an AI API. Optional AI may only annotate uncertainty when a provider is injected.',
] as const;
