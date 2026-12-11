import type { SeoFindingStatus, SeoFindingType, SeoSeverity } from './types';

/** Observable index signals. Not Google index status. */
export type IndexabilityStatus =
  | 'INDEXABLE'
  | 'NON_INDEXABLE'
  | 'BLOCKED'
  | 'CONFLICTING_SIGNALS'
  | 'REQUIRES_REVIEW'
  | 'UNKNOWN';

export type CrawlabilityStatus = 'CRAWLABLE' | 'BLOCKED_BY_ROBOTS' | 'NOT_FETCHED' | 'UNKNOWN';

export type SeoCaseSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO';

export type SeoFailureClass =
  | 'APPLICATION'
  | 'SEO_IMPLEMENTATION'
  | 'CONTENT'
  | 'CONFIGURATION'
  | 'ENVIRONMENT'
  | 'NETWORK'
  | 'TEST_AUTOMATION'
  | 'EXTERNAL_DEPENDENCY'
  | 'UNKNOWN';

export type SeoScoreCategoryId =
  | 'technical-seo'
  | 'indexability'
  | 'crawlability'
  | 'on-page-seo'
  | 'structured-data'
  | 'internal-linking'
  | 'image-seo'
  | 'international-seo'
  | 'performance-page-experience'
  | 'mobile-seo'
  | 'content-signals';

export type SeoTopic =
  | 'http-status'
  | 'https'
  | 'canonical'
  | 'robots'
  | 'sitemap'
  | 'indexing'
  | 'titles'
  | 'meta-descriptions'
  | 'headings'
  | 'content-signals'
  | 'url-quality'
  | 'internal-linking'
  | 'image-seo'
  | 'structured-data'
  | 'hreflang'
  | 'open-graph'
  | 'js-seo'
  | 'crawl-index'
  | 'cwv'
  | 'mobile';

export interface SeoTestCase {
  testId: string;
  category: SeoScoreCategoryId;
  topic: SeoTopic;
  pageUrl: string;
  requirement: string;
  objective: string;
  preconditions: string;
  method: string;
  expected: string;
  actual: string;
  status: SeoFindingStatus;
  severity: SeoCaseSeverity;
  failureClass: SeoFailureClass | null;
  reason: string | null;
  rule: string;
  evidenceId: string | null;
  findingType: SeoFindingType;
  sourceBasis: string;
}

export interface SeoEvidenceRecord {
  evidenceId: string;
  testId: string;
  executionId: string;
  timestamp: string;
  url: string;
  httpStatus: number | null;
  headers: Record<string, string>;
  htmlExcerpt: string | null;
  title: string | null;
  metaDescription: string | null;
  canonical: string | null;
  robots: string | null;
  structuredData: string | null;
  screenshot: string | null;
  console: string | null;
  network: string | null;
  performance: string | null;
  note: string;
}

export interface SeoCategoryScore {
  id: SeoScoreCategoryId;
  name: string;
  tested: number;
  passed: number;
  failed: number;
  warning: number;
  blocked: number;
  notApplicable: number;
  unknown: number;
  status: string;
  /** Null when the category has no pass/fail/warning rows. Not a Google ranking score. */
  score: number | null;
  scoreExplanation: string;
}

export interface SeoUrlInventoryRow {
  url: string;
  httpStatus: number | null;
  urlClass: string;
  crawlability: CrawlabilityStatus;
  indexability: IndexabilityStatus;
  indexabilityNote: string;
  inSitemap: boolean | null;
  orphan: 'NO' | 'CANDIDATE' | 'UNKNOWN' | 'NOT_APPLICABLE';
}

export interface SeoCoverage {
  applicable: number;
  executed: number;
  blocked: number;
  notTested: number;
  unknown: number;
  notApplicable: number;
  /** Executed applicable checks ÷ applicable checks. Null when nothing was applicable. */
  percent: number | null;
  complete: boolean;
  note: string;
}

export interface SeoRecommendation {
  testId: string;
  severity: SeoCaseSeverity;
  problem: string;
  recommendation: string;
  findingType: 'RECOMMENDATION';
  /** Classification of the finding this recommendation cites. */
  basedOnFindingType: SeoFindingType;
  sourceBasis: string;
}

export interface SeoReportSubsection {
  id: string;
  title: string;
  status: string;
  paragraphs: string[];
  fields: Array<{ label: string; value: string }>;
  tables: Array<{ caption: string; headers: string[]; rows: string[][]; emptyReason: string }>;
  lists: string[];
}

export interface ProfessionalSeoResult {
  generatedAt: string;
  executionId: string;
  target: string;
  maxPages: number;
  pagesAnalyzed: number;
  truncated: boolean;
  passed: boolean;
  overallStatus: string;
  criticalFailCount: number;
  scoreNote: string;
  disclaimer: string;
  limitations: string[];
  inventory: SeoUrlInventoryRow[];
  cases: SeoTestCase[];
  scores: SeoCategoryScore[];
  coverage: SeoCoverage;
  recommendations: SeoRecommendation[];
  subsections: SeoReportSubsection[];
  evidence: SeoEvidenceRecord[];
  findings: Array<{
    id: string;
    rule: string;
    severity: SeoSeverity;
    status: SeoFindingStatus;
    page: string;
    detail: string;
    expected?: string;
    actual?: string;
  }>;
}

export const SEO_SCORE_CATEGORIES: Array<{ id: SeoScoreCategoryId; name: string }> = [
  { id: 'technical-seo', name: 'Technical SEO' },
  { id: 'indexability', name: 'Indexability' },
  { id: 'crawlability', name: 'Crawlability' },
  { id: 'on-page-seo', name: 'On-Page SEO' },
  { id: 'structured-data', name: 'Structured Data' },
  { id: 'internal-linking', name: 'Internal Linking' },
  { id: 'image-seo', name: 'Image SEO' },
  { id: 'international-seo', name: 'International SEO' },
  { id: 'performance-page-experience', name: 'Performance/Page Experience' },
  { id: 'mobile-seo', name: 'Mobile SEO' },
  { id: 'content-signals', name: 'Content Signals' },
];

export const SEO_REPORT_SUBSECTION_TITLES = [
  'Executive Summary',
  'Scope and Methodology',
  'Coverage',
  'Category Scores',
  'URL Inventory and Classification',
  'HTTP Status',
  'HTTPS',
  'Canonical',
  'Robots.txt',
  'XML Sitemap and HTML Sitemap',
  'Indexing Directives',
  'Titles',
  'Meta Descriptions',
  'Headings',
  'Content Quality Signals',
  'URL Quality',
  'Internal Linking',
  'Image SEO',
  'Structured Data',
  'Hreflang',
  'Open Graph and Twitter',
  'JavaScript SEO',
  'Crawlability vs Indexability',
  'Core Web Vitals',
  'Mobile SEO',
  'Safe Limitations',
  'Recommendations',
] as const;

export const SEO_SAFE_LIMITATIONS = [
  'Google index status cannot be verified without Search Console. INDEXABLE means observable signals allow indexing, not that Google has indexed the URL.',
  'Rankings cannot be verified. Category scores are explainable QA scores, not a prediction that a page will rank.',
  'Googlebot behavior cannot be verified. JavaScript comparisons use this browser and are labeled browser-based evidence.',
  'Manual content quality cannot be verified.',
  'Factual accuracy cannot be verified.',
  'Search volume cannot be verified.',
  'Competitors cannot be verified.',
  'Spam policy cannot be verified.',
  'Rich results are not guaranteed. Valid JSON-LD only shows that a script parsed and named a type.',
  'A sitemap is not required for every site. A missing /sitemap.xml is not a defect unless robots.txt advertises that URL.',
  'Exactly one H1 is not required. Empty alt on a decorative image is not a failure.',
  'Core Web Vitals from Playwright are lab measurements. INP is not measured without a real interaction. Field CrUX data is not collected here.',
  'The crawl is bounded (same-origin, max pages). Orphan and hreflang return-tag gaps outside that bound stay UNKNOWN or NOT_TESTED.',
];
