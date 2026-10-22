export type SeoSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export type SeoFindingStatus =
  | 'PASS'
  | 'FAIL'
  | 'WARNING'
  | 'NOTE'
  | 'NOT_TESTED'
  | 'BLOCKED'
  | 'NOT_APPLICABLE'
  | 'UNKNOWN'
  | 'REQUIRES_REVIEW'
  | 'REQUIRES_CONFIGURATION';

export type SeoFindingType =
  | 'HARD TECHNICAL REQUIREMENT'
  | 'BEST PRACTICE'
  | 'OBSERVATION'
  | 'RECOMMENDATION';

export interface SeoFinding {
  id: string;
  rule: string;
  severity: SeoSeverity;
  /** The affected page URL, or 'site-wide' / origin for a cross-page finding. */
  page: string;
  detail: string;
  /** Suites that produced this finding after merge (e.g. suite, discovery). */
  sources?: string[];
  status?: SeoFindingStatus;
  expected?: string;
  actual?: string;
  /** Knowledge-source classification. Not a ranking law. */
  findingType?: SeoFindingType;
  sourceBasis?: string;
}

export interface SeoAnalysisResult {
  analyzedAt: string;
  pagesAnalyzed: number;
  findings: SeoFinding[];
}

export interface SeoSuiteSummary {
  generatedAt: string;
  target: string | null;
  passed: boolean;
  failCount: number;
  passCount?: number;
  warningCount?: number;
  noteCount?: number;
  notTestedCount?: number;
  blockedCount?: number;
  pagesAnalyzed: number;
  rawFindingCount: number;
  uniqueFindingCount: number;
  bySeverity?: Record<'critical' | 'high' | 'medium' | 'low' | 'info', number>;
  /** Evidence-based percent. Null when nothing applicable was executed. Not a ranking score. */
  coveragePercent?: number | null;
  criticalFailCount?: number;
  overallStatus?: string;
  scoreNote?: string;
  findings: SeoFinding[];
  disclaimer?: string;
  limitations?: string[];
}

export const SEO_LIMITATIONS = [
  'Technical SEO from discovery evidence plus observational GET/HEAD of robots.txt, sitemap.xml, and discovered same-origin links — not a ranking, crawl-budget, or content-strategy audit.',
  'A preferred trailing-slash, www, or scheme policy is not invented.',
  'A 404 URL is not invented unless seo.missingPath is configured.',
  'Redirect destinations are not judged correct unless seo.expectedRedirects names them.',
  'Meta tags and structure are observed at crawl time and on a single GET of each crawled page.',
  'Google index status cannot be verified without Search Console.',
  'Rankings cannot be verified. This engine does not claim a position or that SEO is perfect.',
  'Googlebot behavior cannot be verified. JavaScript comparisons are browser-based evidence only.',
  'Manual content quality cannot be verified.',
  'Factual accuracy cannot be verified.',
  'Search volume cannot be verified.',
  'Competitors cannot be verified.',
  'Spam policy cannot be verified.',
  'Rich results are not guaranteed, even when JSON-LD parses and names a schema type.',
  'A sitemap does not guarantee indexing.',
  'A canonical does not guarantee indexing.',
  'robots.txt controls crawling, not indexing.',
  'A Lighthouse score does not mean a high ranking.',
  'Exact title length, meta description length, keyword count, keyword density, H1 count, and internal-link count are not ranking laws.',
];

export const SEO_DISCLAIMER = SEO_LIMITATIONS[0];
