import {
  SEO_SCORE_CATEGORIES,
  type SeoCategoryScore,
  type SeoCoverage,
  type SeoTestCase,
} from './professional-types';

const EXECUTED = new Set(['PASS', 'FAIL', 'WARNING', 'NOTE']);

export function scoreCategories(cases: SeoTestCase[]): SeoCategoryScore[] {
  return SEO_SCORE_CATEGORIES.map((category) => {
    const rows = cases.filter((row) => row.category === category.id);
    const passed = rows.filter((row) => row.status === 'PASS').length;
    const failed = rows.filter((row) => row.status === 'FAIL').length;
    const warning = rows.filter((row) => row.status === 'WARNING').length;
    const blocked = rows.filter((row) => row.status === 'BLOCKED').length;
    const notApplicable = rows.filter((row) => row.status === 'NOT_APPLICABLE').length;
    const unknown = rows.filter((row) =>
      row.status === 'UNKNOWN' ||
      row.status === 'NOT_TESTED' ||
      row.status === 'REQUIRES_REVIEW' ||
      row.status === 'REQUIRES_CONFIGURATION'
    ).length;
    const tested = rows.length;
    const denominator = passed + failed + warning;
    const score = denominator === 0 ? null : Math.round((passed / denominator) * 1000) / 10;
    const status = categoryStatus(rows);
    const critical = rows.filter((row) => row.status === 'FAIL' && row.severity === 'CRITICAL').length;
    return {
      id: category.id,
      name: category.name,
      tested,
      passed,
      failed,
      warning,
      blocked,
      notApplicable,
      unknown,
      status,
      score,
      scoreExplanation:
        tested === 0
          ? 'No checks were generated for this category.'
          : `Score ${score == null ? 'n/a' : `${score}`} is passed ÷ (passed + failed + warning). Observations are not in that ratio. Best-practice warnings are not critical ranking defects. ${critical} critical failure(s). A Lighthouse score, sitemap, canonical, robots.txt, or structured data block does not guarantee indexing or rich results.`,
    };
  });
}

export function categoryStatus(rows: SeoTestCase[]): string {
  if (rows.length === 0) return 'NOT_TESTED';
  if (rows.some((row) => row.status === 'FAIL')) return 'FAIL';
  if (rows.some((row) => row.status === 'BLOCKED')) return 'BLOCKED';
  if (rows.some((row) => row.status === 'UNKNOWN')) return 'UNKNOWN';
  if (rows.some((row) => row.status === 'REQUIRES_CONFIGURATION')) return 'REQUIRES_CONFIGURATION';
  if (rows.some((row) => row.status === 'NOT_TESTED')) return 'NOT_TESTED';
  if (rows.some((row) => row.status === 'REQUIRES_REVIEW')) return 'REQUIRES_REVIEW';
  if (rows.some((row) => row.status === 'WARNING')) return 'WARNING';
  if (rows.every((row) => row.status === 'NOT_APPLICABLE')) return 'NOT_APPLICABLE';
  if (rows.some((row) => row.status === 'PASS')) return 'PASS';
  if (rows.some((row) => row.status === 'NOTE')) return 'RECORDED';
  return 'UNKNOWN';
}

export function overallStatus(cases: SeoTestCase[]): string {
  return categoryStatus(cases);
}

export function coverageFromCases(cases: SeoTestCase[]): SeoCoverage {
  const notApplicable = cases.filter((row) => row.status === 'NOT_APPLICABLE').length;
  const applicable = cases.length - notApplicable;
  const executed = cases.filter((row) => EXECUTED.has(row.status)).length;
  const blocked = cases.filter((row) => row.status === 'BLOCKED').length;
  const notTested = cases.filter(
    (row) => row.status === 'NOT_TESTED' || row.status === 'REQUIRES_CONFIGURATION' || row.status === 'REQUIRES_REVIEW'
  ).length;
  const unknown = cases.filter((row) => row.status === 'UNKNOWN').length;
  const percent = applicable === 0 ? null : Math.round((executed / applicable) * 1000) / 10;
  const complete = percent === 100 && blocked === 0 && notTested === 0 && unknown === 0;
  return {
    applicable,
    executed,
    blocked,
    notTested,
    unknown,
    notApplicable,
    percent,
    complete,
    note: complete
      ? 'Coverage is 100% of applicable SEO checks in this bounded run. It is not a claim that every possible URL or ranking factor was tested.'
      : 'Coverage is executed applicable checks divided by applicable checks. Blocked, not tested, unknown, and requires-review checks stay outside the executed count, so coverage is not 100%.',
  };
}
