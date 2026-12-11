import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ExecutionIdentity } from '../../lib/qa-report/execution-archive';
import { assignSourceRuns, sourceRunWindow, type SourceFile } from './collect';
import { canonicalMixedRunsLine } from './persist';

const RUN = 'QA-Automation_2026-10-21_11-50-09_PKT';
const identity = { executionId: RUN, startTime: '2026-10-21T11:50:09+05:00' } as ExecutionIdentity;
const orchestrator = { executionId: RUN, generatedAt: '2026-10-21T23:28:23.129Z' };

const insideRun: SourceFile[] = [
  { suite: 'e2e', path: 'reports/playwright/e2e/results.json', startedAt: '2026-10-21T06:52:06.060Z' },
  { suite: 'accessibility', path: 'reports/playwright/accessibility/results.json', startedAt: '2026-10-21T23:01:33.606Z' },
  { suite: 'smoke', path: 'reports/smoke/summary.json', startedAt: '2026-10-21T23:26:44.194Z' },
  { suite: 'localization', path: 'reports/localization/summary.json', startedAt: '2026-10-21T23:27:17.645Z' },
];

describe('canonical source runs', () => {
  it('assigns Playwright and engine suites by their own timestamp inside the run window', () => {
    const window = sourceRunWindow(RUN, identity, orchestrator, new Date('2026-10-27T07:16:40Z'));
    const sources = assignSourceRuns(
      [
        ...insideRun,
        { suite: 'responsive', path: 'reports/playwright/responsive/results.json', startedAt: '2026-10-27T06:35:10.824Z' },
      ],
      window
    );
    assert.deepEqual(
      sources.map((source) => [source.suite, source.runId, source.inCurrentRun]),
      [
        ['e2e', RUN, true],
        ['accessibility', RUN, true],
        ['smoke', RUN, true],
        ['localization', RUN, true],
        ['responsive', 'standalone run started 2026-10-27T06:35:10Z', false],
      ]
    );
    assert.equal(
      canonicalMixedRunsLine({ sources }),
      'MIXED RUNS: responsive from standalone run started 2026-10-27T06:35:10Z'
    );
  });

  it('returns no MIXED RUNS line when every suite started inside the current run window', () => {
    const sources = assignSourceRuns(insideRun, sourceRunWindow(RUN, identity, orchestrator));
    assert.ok(sources.every((source) => source.runId === RUN && source.inCurrentRun));
    assert.equal(canonicalMixedRunsLine({ sources }), null);
  });

  it('ends the window at the rebuild time while the run has no orchestrator summary yet', () => {
    const previousRun = { executionId: 'QA-Automation_2026-10-20_09-00-00_PKT', generatedAt: '2026-10-20T10:00:00Z' };
    const window = sourceRunWindow(RUN, identity, previousRun, new Date('2026-10-21T12:00:00Z'));
    assert.equal(window.endMs, Date.parse('2026-10-21T12:00:00Z'));
    const [late] = assignSourceRuns(
      [{ suite: 'visual', path: 'reports/playwright/visual/results.json', startedAt: '2026-10-21T13:00:00Z' }],
      window
    );
    assert.equal(late?.inCurrentRun, false);
  });

  it('names a suite with no timestamp as unknown run', () => {
    const sources = assignSourceRuns(
      [{ suite: 'regression', path: 'reports/regression/summary.json', startedAt: null }],
      sourceRunWindow(RUN, identity, orchestrator)
    );
    assert.equal(canonicalMixedRunsLine({ sources }), 'MIXED RUNS: regression from unknown run');
  });

  it('does not judge membership without an execution identity for the run', () => {
    const sources = assignSourceRuns(insideRun, sourceRunWindow('RUN-NO-IDENTITY', null, null));
    assert.ok(sources.every((source) => source.inCurrentRun));
    assert.equal(canonicalMixedRunsLine({ sources }), null);
  });

  it('returns no line for summaries written before sources existed', () => {
    assert.equal(canonicalMixedRunsLine({}), null);
    assert.equal(canonicalMixedRunsLine(null), null);
  });
});
