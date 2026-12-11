import type { IntelligenceResult } from './types';

function line(label: string, value: string | number | boolean): string {
  return `- **${label}:** ${value}`;
}

/**
 * Human-readable intelligence report. Anyone on the team should be able to
 * read this without opening the JSON files.
 */
export function renderIntelligenceMarkdown(result: IntelligenceResult): string {
  const { audit, classification, siteClassification, classificationRefresh, executionPlan, planValidation, strategy } =
    result;
  const kindRows = Object.entries(classification.byKind)
    .filter(([, count]) => count > 0)
    .map(([kind, count]) => `| ${kind} | ${count} |`)
    .join('\n');

  const gapRows =
    audit.gaps.length === 0
      ? '_No audit gaps recorded._'
      : [
          '| Id | Status | Detail |',
          '| --- | --- | --- |',
          ...audit.gaps.map((gap) => `| ${gap.id} | ${gap.status} | ${gap.detail.replace(/\|/g, '/')} |`),
        ].join('\n');

  const artifactRows = [
    '| Artifact | Path | Presence |',
    '| --- | --- | --- |',
    ...audit.artifacts.map((row) => `| ${row.id} | ${row.path} | ${row.presence} |`),
  ].join('\n');

  const pageRows =
    classification.pages.length === 0
      ? '_No pages were available to classify._'
      : [
          '| Page | Kind | Access | Evidence |',
          '| --- | --- | --- | --- |',
          ...classification.pages.map(
            (page) =>
              `| ${page.url} | ${page.kind} | ${page.access ?? '—'} | ${page.evidence.join('; ').replace(/\|/g, '/')} |`
          ),
        ].join('\n');

  return [
    '# Website Intelligence Report',
    '',
    result.disclaimer,
    '',
    '## Engine status',
    '',
    line('Status', result.status),
    line('Reason', result.statusReason),
    line('Enabled', result.enabled),
    line('Generated at', result.generatedAt),
    line('Seed URL', audit.seedUrl ?? '(none recorded)'),
    '',
    '## 1. Audit',
    '',
    line('Completeness', audit.completeness),
    line('Completeness reason', audit.completenessReason),
    line('Pages', audit.counts.pages),
    line('Routes', audit.counts.routes),
    line('UI elements', audit.counts.elements),
    line('Forms (observed)', audit.counts.forms),
    line('Links (observed)', audit.counts.links),
    line('Gated pages', audit.counts.gatedPages),
    line('Error pages', audit.counts.errorPages),
    line('Skipped by scope', audit.counts.skippedByScope),
    line('Crawl truncated', audit.counts.truncated),
    '',
    '### Artifacts',
    '',
    artifactRows,
    '',
    '### Gaps',
    '',
    gapRows,
    '',
    '## 2. Site classification',
    '',
    line('Schema', siteClassification.schema),
    line('Primary type', siteClassification.primaryType),
    line('Secondary types', siteClassification.secondaryTypes.join(', ') || '(none)'),
    line('Confidence', `${siteClassification.confidence} (${siteClassification.confidenceBand})`),
    line('Method', siteClassification.method),
    line('AI used', siteClassification.aiUsed),
    '',
    siteClassification.uncertainty.length > 0
      ? ['### Uncertainty', '', ...siteClassification.uncertainty.map((row) => `- ${row}`), ''].join('\n')
      : '',
    'This is not a QA verdict and does not start test suites.',
    '',
    '## 3. QA strategy plan',
    '',
    line('Schema', executionPlan.schema),
    line('Selected', executionPlan.selected.length),
    line('NOT_APPLICABLE', executionPlan.notApplicable.length),
    line('NOT_TESTED', executionPlan.notTested.length),
    line('BLOCKED', executionPlan.blocked.length),
    line('REQUIRES_CONFIGURATION', executionPlan.requiresConfiguration.length),
    line('Execution order', executionPlan.executionOrder.join(' → ') || '(none)'),
    '',
    executionPlan.note,
    '',
    'Classification is relevant only. OBSERVED capabilities make a module applicable even when the primary type does not match. Missing prerequisites and safety gates block execution. SELECTED is not a test result.',
    '',
    line('Classification refresh', classificationRefresh.updated ? 'UPDATED' : classificationRefresh.compared ? 'unchanged' : 'not compared'),
    line('Refresh reason', classificationRefresh.reason),
    line('Plan-gated stages selected', planValidation.selectedStageKeys.join(', ') || '(none)'),
    line(
      'Plan-gated stages held back',
      planValidation.skippedStages.map((row) => `${row.stageKey}:${row.status}`).join(', ') || '(none)'
    ),
    '',
    '| Module | Decision | Reason |',
    '| --- | --- | --- |',
    ...executionPlan.decisions.map(
      (row) => `| ${row.id} | ${row.decision} | ${row.reason.replace(/\|/g, '/')} |`
    ),
    '',
    executionPlan.safetyRestrictions.length > 0
      ? ['### Safety restrictions', '', ...executionPlan.safetyRestrictions.map((row) => `- ${row}`), ''].join('\n')
      : '',
    executionPlan.unresolvedUncertainties.length > 0
      ? ['### Unresolved uncertainties', '', ...executionPlan.unresolvedUncertainties.map((row) => `- ${row}`), ''].join(
          '\n'
        )
      : '',
    '## 4. Page classification',
    '',
    kindRows
      ? ['| Kind | Pages |', '| --- | --- |', kindRows].join('\n')
      : '_No pages were classified._',
    '',
    pageRows,
    '',
    '## 5. Page-level suite rows',
    '',
    line('PLANNED', strategy.plannedCount),
    line('BLOCKED', strategy.blockedCount),
    line('NOT_TESTED', strategy.notTestedCount),
    line('REQUIRES_CONFIGURATION', strategy.requiresConfigurationCount),
    line('NOT_APPLICABLE', strategy.notApplicableCount),
    '',
    'These rows are a plan. They are not test results. Other npm suites still have to run.',
    '',
    '| Suite | Action | Count |',
    '| --- | --- | --- |',
    ...['PLANNED', 'BLOCKED', 'NOT_TESTED', 'REQUIRES_CONFIGURATION', 'NOT_APPLICABLE'].map((action) => {
      const count = strategy.items.filter((row) => row.action === action).length;
      return `| *(all suites)* | ${action} | ${count} |`;
    }),
    '',
    '### Limitations',
    '',
    ...result.limitations.map((row) => `- ${row}`),
    '',
  ].join('\n');
}
