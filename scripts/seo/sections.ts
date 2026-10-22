import { SEO_REPORT_SUBSECTION_TITLES, SEO_SAFE_LIMITATIONS, type SeoReportSubsection, type SeoTestCase } from './professional-types';
import type { ProfessionalSeoResult } from './professional-types';

function table(cases: SeoTestCase[]) {
  return {
    caption: 'Checks',
    headers: ['Test ID', 'Page URL', 'Finding type', 'Status', 'Severity', 'Failure class', 'Expected', 'Actual', 'Source'],
    rows: cases.map((row) => [
      row.testId,
      row.pageUrl,
      row.findingType,
      row.status,
      row.severity,
      row.failureClass ?? '',
      row.expected,
      row.actual,
      row.sourceBasis,
    ]),
    emptyReason: 'No checks were generated for this subsection.',
  };
}

function statusOf(cases: SeoTestCase[], fallback: string): string {
  if (cases.some((row) => row.status === 'FAIL')) return 'FAIL';
  if (cases.some((row) => row.status === 'BLOCKED')) return 'BLOCKED';
  if (cases.some((row) => row.status === 'UNKNOWN')) return 'UNKNOWN';
  if (cases.some((row) => row.status === 'REQUIRES_REVIEW')) return 'REQUIRES_REVIEW';
  if (cases.some((row) => row.status === 'WARNING')) return 'WARNING';
  if (cases.length === 0) return fallback;
  if (cases.every((row) => row.status === 'NOT_APPLICABLE')) return 'NOT_APPLICABLE';
  if (cases.some((row) => row.status === 'NOT_TESTED')) return 'NOT_TESTED';
  return 'RECORDED';
}

function topicSection(
  id: string,
  title: string,
  cases: SeoTestCase[],
  paragraphs: string[]
): SeoReportSubsection {
  return {
    id,
    title,
    status: statusOf(cases, 'NOT_TESTED'),
    paragraphs,
    fields: [
      { label: 'Checks', value: String(cases.length) },
      { label: 'Failed', value: String(cases.filter((row) => row.status === 'FAIL').length) },
    ],
    tables: [table(cases)],
    lists: [],
  };
}

export function buildSeoSubsections(result: Pick<
  ProfessionalSeoResult,
  | 'target'
  | 'executionId'
  | 'generatedAt'
  | 'maxPages'
  | 'pagesAnalyzed'
  | 'truncated'
  | 'overallStatus'
  | 'criticalFailCount'
  | 'scoreNote'
  | 'coverage'
  | 'scores'
  | 'inventory'
  | 'cases'
  | 'recommendations'
  | 'limitations'
>): SeoReportSubsection[] {
  const byTopic = (topic: SeoTestCase['topic']) => result.cases.filter((row) => row.topic === topic);
  const titles = SEO_REPORT_SUBSECTION_TITLES;
  const sections: SeoReportSubsection[] = [
    {
      id: 'executive-summary',
      title: titles[0],
      status: result.overallStatus,
      paragraphs: [
        `Target ${result.target}. Execution ${result.executionId}. Generated ${result.generatedAt}.`,
        result.criticalFailCount > 0
          ? `${result.criticalFailCount} critical failure(s) are open. They are not offset by any category score.`
          : 'No critical failures were recorded in this run.',
        result.scoreNote,
        'This is technical SEO QA. Findings are HARD TECHNICAL REQUIREMENT, BEST PRACTICE, OBSERVATION, or RECOMMENDATION. Observations are not failures. A Lighthouse score, sitemap, canonical, robots.txt, or structured data block does not guarantee indexing or rich results.',
      ],
      fields: [
        { label: 'Overall status', value: result.overallStatus },
        { label: 'Critical failures', value: String(result.criticalFailCount) },
        { label: 'Coverage', value: result.coverage.percent == null ? 'UNKNOWN' : `${result.coverage.percent}%` },
        { label: 'Pages analyzed', value: String(result.pagesAnalyzed) },
      ],
      tables: [],
      lists: [],
    },
    {
      id: 'scope-methodology',
      title: titles[1],
      status: 'RECORDED',
      paragraphs: [
        'Flow: DISCOVER → INVENTORY → CLASSIFY → VALIDATE → SCORE → EVIDENCE → REPORT. Retest uses the existing retest engine and keeps the original evidence snapshot.',
        `Crawl bound: same-origin, max ${result.maxPages} pages. Truncated: ${result.truncated}.`,
        'HTTP checks cover status, headers, robots.txt, and sitemaps. Playwright supplies rendered DOM, a seed screenshot, lab timings, and one mobile overflow check.',
        'Accessibility, content, and performance engines are referenced when their artifacts exist. They are not re-run here.',
      ],
      fields: [],
      tables: [],
      lists: [],
    },
    {
      id: 'coverage',
      title: titles[2],
      status: result.coverage.complete ? 'RECORDED' : 'RECORDED',
      paragraphs: [result.coverage.note],
      fields: [
        { label: 'Applicable', value: String(result.coverage.applicable) },
        { label: 'Executed', value: String(result.coverage.executed) },
        { label: 'Blocked', value: String(result.coverage.blocked) },
        { label: 'Not tested', value: String(result.coverage.notTested) },
        { label: 'Unknown', value: String(result.coverage.unknown) },
        { label: 'Not applicable', value: String(result.coverage.notApplicable) },
        { label: 'Coverage %', value: result.coverage.percent == null ? 'UNKNOWN' : String(result.coverage.percent) },
      ],
      tables: [],
      lists: [],
    },
    {
      id: 'category-scores',
      title: titles[3],
      status: result.overallStatus,
      paragraphs: [result.scoreNote],
      fields: [],
      tables: [
        {
          caption: 'Category scores',
          headers: ['Category', 'Status', 'Tested', 'Passed', 'Failed', 'Warning', 'Blocked', 'Not applicable', 'Unknown', 'Score'],
          rows: result.scores.map((row) => [
            row.name,
            row.status,
            String(row.tested),
            String(row.passed),
            String(row.failed),
            String(row.warning),
            String(row.blocked),
            String(row.notApplicable),
            String(row.unknown),
            row.score == null ? 'n/a' : String(row.score),
          ]),
          emptyReason: 'No category scores were calculated.',
        },
      ],
      lists: result.scores.map((row) => `${row.name}: ${row.scoreExplanation}`),
    },
    {
      id: 'url-inventory',
      title: titles[4],
      status: result.inventory.length ? 'RECORDED' : 'NOT_TESTED',
      paragraphs: ['URLs are classified. A crawled URL is not assumed to require indexing.'],
      fields: [],
      tables: [
        {
          caption: 'URL inventory',
          headers: ['URL', 'HTTP', 'Class', 'Crawlability', 'Indexability', 'In sitemap', 'Orphan', 'Note'],
          rows: result.inventory.map((row) => [
            row.url,
            row.httpStatus == null ? '' : String(row.httpStatus),
            row.urlClass,
            row.crawlability,
            row.indexability,
            row.inSitemap == null ? 'UNKNOWN' : row.inSitemap ? 'yes' : 'no',
            row.orphan,
            row.indexabilityNote,
          ]),
          emptyReason: 'No URLs were inventoried.',
        },
      ],
      lists: [],
    },
    topicSection('http-status', titles[5], byTopic('http-status'), [
      'Non-200 responses are classified. Redirects, 404s, and gated responses are not automatic defects.',
    ]),
    topicSection('https', titles[6], byTopic('https'), ['Public HTTP URLs are critical. Loopback HTTP is not failed.']),
    topicSection('canonical', titles[7], byTopic('canonical'), [
      'A missing canonical is a warning. A different canonical target is not judged incorrect.',
    ]),
    topicSection('robots', titles[8], byTopic('robots'), ['A missing robots.txt is not a defect. An HTML document at /robots.txt is.']),
    topicSection('sitemap', titles[9], byTopic('sitemap'), [
      'A well-known sitemap miss is not a defect. A sitemap advertised by robots.txt that 404s is a failure. HTML sitemaps are recorded only when discovered.',
    ]),
    topicSection('indexing', titles[10], byTopic('indexing'), [
      'Meta robots and X-Robots-Tag are observations. nofollow does not by itself change indexability.',
    ]),
    topicSection('titles', titles[11], byTopic('titles'), ['Empty titles on fetched documents fail. Titles are not a ranking promise.']),
    topicSection('meta-descriptions', titles[12], byTopic('meta-descriptions'), ['Missing meta descriptions are recorded as content findings.']),
    topicSection('headings', titles[13], byTopic('headings'), ['Zero or multiple H1 elements are warnings. Exactly one H1 is not required.']),
    topicSection('content-signals', titles[14], [...byTopic('content-signals')], [
      'Only observable signals are recorded. Factual accuracy and manual quality are not judged. Accessibility and content engines are referenced, not duplicated.',
    ]),
    topicSection('url-quality', titles[15], byTopic('url-quality'), [
      'Duplicate host, scheme, and slash variants are observed. A preferred form is not invented.',
    ]),
    topicSection('internal-linking', titles[16], byTopic('internal-linking'), [
      'Orphan pages are candidates only when the bounded crawl can see inbound links. A truncated crawl stays UNKNOWN.',
    ]),
    topicSection('image-seo', titles[17], byTopic('image-seo'), [
      'Empty alt and presentation roles are decorative and do not fail. Content images without an alt attribute do.',
    ]),
    topicSection('structured-data', titles[18], byTopic('structured-data'), [
      'JSON-LD is checked for valid JSON and the type found on the page. Product schema is not forced. Rich results are not guaranteed.',
    ]),
    topicSection('hreflang', titles[19], byTopic('hreflang'), [
      'Hreflang runs only when annotations were discovered or seo.international is configured.',
    ]),
    topicSection('open-graph', titles[20], byTopic('open-graph'), [
      'Open Graph and Twitter cards are observations. Absence is not a critical failure.',
    ]),
    topicSection('js-seo', titles[21], byTopic('js-seo'), [
      'Differences are browser-based evidence from initial HTML versus rendered DOM. This is not Googlebot behavior.',
    ]),
    topicSection('crawl-index', titles[22], byTopic('crawl-index'), [
      'Crawlability (robots.txt) and indexability (directives, canonical, sitemap conflicts) are separate. INDEXABLE is not Search Console status.',
    ]),
    topicSection('cwv', titles[23], byTopic('cwv'), [
      'LCP, INP, and CLS are taken from the performance engine when present. Otherwise Playwright lab numbers are labeled with their limits. Thresholds are not invented.',
    ]),
    topicSection('mobile', titles[24], byTopic('mobile'), ['Viewport meta and one 390px overflow check on the seed page.']),
    {
      id: 'limitations',
      title: titles[25],
      status: 'RECORDED',
      paragraphs: ['The following cannot be verified by this engine.'],
      fields: [],
      tables: [],
      lists: result.limitations.length ? result.limitations : [...SEO_SAFE_LIMITATIONS],
    },
    {
      id: 'recommendations',
      title: titles[26],
      status: result.recommendations.length ? 'RECORDED' : 'RECORDED',
      paragraphs: [
        result.recommendations.length
          ? 'Each recommendation cites a finding from this execution.'
          : 'No recommendations. This run had no fail, warning, or requires-review finding to act on.',
      ],
      fields: [],
      tables: [
        {
          caption: 'Recommendations tied to findings',
          headers: ['Test ID', 'Finding type', 'Based on', 'Severity', 'Problem', 'Recommendation', 'Source'],
          rows: result.recommendations.map((row) => [
            row.testId,
            row.findingType,
            row.basedOnFindingType,
            row.severity,
            row.problem,
            row.recommendation,
            row.sourceBasis,
          ]),
          emptyReason: 'No recommendations were generated because no actionable findings were recorded.',
        },
      ],
      lists: [],
    },
  ];
  return sections;
}
