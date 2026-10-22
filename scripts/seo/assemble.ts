import { SEO_DISCLAIMER, SEO_LIMITATIONS, type SeoSeverity } from './types';
import { buildInventory, buildProfessionalCases, type ProfessionalBuildInput } from './cases';
import { SEO_SAFE_LIMITATIONS, type ProfessionalSeoResult, type SeoEvidenceRecord, type SeoRecommendation, type SeoTestCase } from './professional-types';
import { coverageFromCases, overallStatus, scoreCategories } from './score';
import { buildSeoSubsections } from './sections';
import { recommendationForFinding } from './knowledge-policy';
import { relevantHeaders } from './signals';

const EVIDENCE_STATUSES = new Set(['FAIL', 'WARNING', 'BLOCKED', 'REQUIRES_REVIEW', 'UNKNOWN']);

function toSeverity(value: SeoTestCase['severity']): SeoSeverity {
  return value.toLowerCase() as SeoSeverity;
}

function recommendationsFor(cases: SeoTestCase[]): SeoRecommendation[] {
  const rows: SeoRecommendation[] = [];
  for (const row of cases) {
    const text = recommendationForFinding(row);
    if (!text) continue;
    rows.push({
      testId: row.testId,
      severity: row.severity,
      problem: `${row.rule} on ${row.pageUrl}: ${row.actual}`,
      recommendation: text,
      findingType: 'RECOMMENDATION',
      basedOnFindingType: row.findingType,
      sourceBasis: row.sourceBasis,
    });
  }
  return rows;
}

export function assembleProfessionalSeo(
  input: ProfessionalBuildInput & { executionId: string; generatedAt: string; maxPages: number }
): ProfessionalSeoResult {
  const inventory = buildInventory(input);
  const cases = buildProfessionalCases(input, inventory);
  const evidence: SeoEvidenceRecord[] = [];
  let evidenceSeq = 1;
  for (const row of cases) {
    if (!EVIDENCE_STATUSES.has(row.status)) continue;
    if (evidence.length >= 40) break;
    const page = input.pages.find((item) => item.url === row.pageUrl);
    const evidenceId = `EVID-${String(evidenceSeq).padStart(3, '0')}`;
    evidenceSeq += 1;
    row.evidenceId = evidenceId;
    const signals = page?.initial ?? page?.rendered ?? null;
    evidence.push({
      evidenceId,
      testId: row.testId,
      executionId: input.executionId,
      timestamp: input.generatedAt,
      url: row.pageUrl,
      httpStatus: page?.status ?? null,
      headers: relevantHeaders(page?.headers ?? {}),
      htmlExcerpt: page?.htmlExcerpt ?? null,
      title: signals?.title ?? null,
      metaDescription: signals?.metaDescription ?? null,
      canonical: signals?.canonical ?? null,
      robots: signals?.robotsMeta ?? page?.headers['x-robots-tag'] ?? null,
      structuredData: signals ? JSON.stringify(signals.jsonLd).slice(0, 1500) : null,
      screenshot: page?.screenshot ?? null,
      console: null,
      network: page?.error ?? null,
      performance:
        page?.lcpMs != null || page?.cls != null
          ? `LCP=${page?.lcpMs ?? 'NOT_AVAILABLE'}; CLS=${page?.cls ?? 'NOT_AVAILABLE'}; INP=NOT_TESTED`
          : null,
      note: row.actual,
    });
  }

  const scores = scoreCategories(cases);
  const coverage = coverageFromCases(cases);
  const status = overallStatus(cases);
  const criticalFailCount = cases.filter((row) => row.status === 'FAIL' && row.severity === 'CRITICAL').length;
  const recommendations = recommendationsFor(cases);
  const limitations = [...SEO_LIMITATIONS, ...SEO_SAFE_LIMITATIONS.filter((line) => !SEO_LIMITATIONS.includes(line))];
  const scoreNote =
    criticalFailCount > 0
      ? `${criticalFailCount} critical failure(s) are recorded separately from category scores. A higher score does not hide them. Scores are not a Google ranking.`
      : 'Category scores are passed ÷ (passed + failed + warning). They are not a Google ranking score. Observations are not failures. Best-practice warnings are not critical ranking defects. A Lighthouse score, sitemap, canonical, robots.txt file, or structured-data block does not guarantee indexing or rich results.';

  const partial = {
    target: input.target,
    executionId: input.executionId,
    generatedAt: input.generatedAt,
    maxPages: input.maxPages,
    pagesAnalyzed: input.pages.length,
    truncated: input.truncated,
    overallStatus: status,
    criticalFailCount,
    scoreNote,
    coverage,
    scores,
    inventory,
    cases,
    recommendations,
    limitations,
  };

  return {
    ...partial,
    passed: status !== 'FAIL' && status !== 'BLOCKED' && !cases.some((row) => row.status === 'FAIL'),
    disclaimer: SEO_DISCLAIMER,
    subsections: buildSeoSubsections(partial),
    evidence,
    findings: cases.map((row) => ({
      id: row.testId,
      rule: row.rule,
      severity: toSeverity(row.severity),
      status: row.status,
      page: row.pageUrl,
      detail: row.actual,
      expected: row.expected,
      actual: row.actual,
      findingType: row.findingType,
      sourceBasis: row.sourceBasis,
    })),
  };
}
