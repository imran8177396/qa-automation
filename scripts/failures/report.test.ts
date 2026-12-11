import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { NOT_AVAILABLE } from '../lib/suite-origin';
import { buildFailureAnalysisSummary, renderFailureAnalysisMarkdown, writeFailureAnalysisReports } from './report';
import type { FailureEvidence } from './types';

describe('failure analysis report', () => {
  it('records NOTHING_TO_ANALYZE when the evidence set is empty', () => {
    const summary = buildFailureAnalysisSummary([], [], '2026-09-16T00:00:00.000Z');
    assert.equal(summary.outcome, 'NOTHING_TO_ANALYZE');
    assert.equal(summary.totalFailures, 0);
    assert.equal(summary.integrity?.failuresConvertedToPass, 0);
    assert.equal(summary.integrity?.assertionsWeakened, 0);
    const md = renderFailureAnalysisMarkdown(summary);
    assert.match(md, /NOTHING_TO_ANALYZE/);
    assert.match(md, /Never convert a classified failure to PASS/);
  });

  it('keeps original FAIL and quotes APPLICATION for a product assertion fixture', () => {
    const evidence: FailureEvidence = {
      id: 'SEO-0001',
      source: 'seo',
      title: 'missing-h1',
      testId: 'SEO-0001',
      specFile: 'reports/seo/summary.json',
      projectName: NOT_AVAILABLE,
      errorMessage: 'Page has no <h1>.\nExpected: at least one h1\nActual: 0',
      stackTrace: NOT_AVAILABLE,
      durationMs: NOT_AVAILABLE,
      retryCount: 0,
      attemptStatuses: ['failed'],
      screenshotPath: null,
      screenshotPresent: false,
      tracePath: null,
      videoPath: null,
    };
    const summary = buildFailureAnalysisSummary([evidence], []);
    assert.equal(summary.outcome, 'ANALYZED');
    assert.equal(summary.failures[0].ownerClassification, 'APPLICATION');
    assert.equal(summary.failures[0].originalStatus, 'FAIL');
    assert.equal(summary.findings[0].originalStatus, 'FAIL');
    const md = renderFailureAnalysisMarkdown(summary);
    assert.match(md, /Classification: APPLICATION/);
    assert.match(md, /originalStatus=FAIL preserved/);
    assert.doesNotMatch(md, /Original status: PASS/);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-fail-report-'));
    writeFailureAnalysisReports(summary, dir);
    assert.equal(fs.existsSync(path.join(dir, 'summary.json')), true);
    assert.equal(fs.existsSync(path.join(dir, 'findings.md')), true);
    assert.equal(fs.existsSync(path.join(dir, 'section-2.16.json')), true);
  });

  function row(partial: Partial<FailureEvidence>): FailureEvidence {
    return {
      id: 'RSP-0001',
      source: 'responsive',
      title: 'synthetic',
      testId: 'tests/e2e/responsive/responsive.spec.ts::synthetic::chromium',
      specFile: 'tests/e2e/responsive/responsive.spec.ts',
      projectName: 'chromium',
      errorMessage: NOT_AVAILABLE,
      stackTrace: NOT_AVAILABLE,
      durationMs: 4_000,
      retryCount: 0,
      attemptStatuses: ['failed'],
      screenshotPath: null,
      screenshotPresent: false,
      tracePath: null,
      videoPath: null,
      ...partial,
    };
  }

  const clip =
    'Error: Responsive check: does not clip landmark content\nAffected element: footer\nExpected: footer does not clip its content on the x-axis\nActual: content is clipped by 206px\n\nexpect(received).toBeTruthy()\n\nReceived: false';
  const noopener =
    'Error: / [non-footer #0] href="https://wa.me/923000000000" rel must include noopener (got rel="")\n\nexpect(received).toBeTruthy()\n\nReceived: false';
  const select =
    "Error: Responsive check: header / nav / footer / hero / media\nlocator.selectOption: Timeout 20000ms exceeded.\nCall log:\n  - waiting for locator('select')";
  const baseline = (id: string) =>
    row({
      id,
      source: 'visual',
      errorMessage: `Error: A snapshot doesn't exist at D:\\SQA\\qa-automation\\visual-baselines\\win32\\chromium\\discovery-${id}-full.png, writing actual.`,
    });

  it('shows confirmed / unconfirmed APPLICATION counts and per-check classes in summary, 2.16 and findings.md', () => {
    const summary = buildFailureAnalysisSummary([
      row({ id: 'RSP-0001', errorMessage: `${clip}\n${select}` }),
      row({ id: 'E2E-0001', source: 'e2e', errorMessage: noopener }),
    ]);
    assert.deepEqual(summary.applicationConfirmation, { confirmed: 1, unconfirmed: 1 });
    assert.deepEqual(summary.section216.applicationConfirmation, { confirmed: 1, unconfirmed: 1 });
    const combined = summary.section216.rows.find((entry) => entry.testId.endsWith('synthetic::chromium') && entry.checks?.length === 2);
    assert.equal(combined?.confirmed, false);
    assert.deepEqual(
      combined?.checks?.map((check) => [check.check, check.ownerClassification]),
      [
        ['Responsive check: does not clip landmark content', 'APPLICATION'],
        ['Responsive check: header / nav / footer / hero / media', 'AUTOMATION'],
      ]
    );
    assert.equal(summary.findings.find((entry) => entry.id === 'E2E-0001')?.confirmed, true);

    const md = renderFailureAnalysisMarkdown(summary);
    assert.match(md, /\| APPLICATION \| 2 \(confirmed 1, unconfirmed 1\) \|/);
    assert.match(md, /- Confirmed: no — confirm against the live page before filing/);
    assert.match(md, /- Confirmed: yes/);
    assert.match(
      md,
      /- Checks: Responsive check: does not clip landmark content → APPLICATION \(unconfirmed\); Responsive check: header \/ nav \/ footer \/ hero \/ media → AUTOMATION/
    );
    assert.match(md, /\| APPLICATION \(unconfirmed\) \| ASSERTION_FAILURE \|/);
    assert.match(md, /\| APPLICATION \(confirmed\) \| ASSERTION_FAILURE \|/);
  });

  it('puts the missing-baseline line near the top of findings.md and in summary.json', () => {
    const summary = buildFailureAnalysisSummary([baseline('home'), baseline('about'), row({ errorMessage: clip })]);
    const expected =
      '2 visual checks were BLOCKED because baseline images do not exist and were excluded from pass rate. Generate and review baselines.';
    assert.equal(summary.missingBaselineNotice, expected);
    assert.equal(summary.section216.missingBaselineNotice, expected);
    assert.equal(summary.byOwnerClass?.CONFIGURATION, 2);
    const md = renderFailureAnalysisMarkdown(summary);
    assert.ok(md.indexOf(expected) > 0);
    assert.ok(md.indexOf(expected) < md.indexOf('Outcome:'), 'notice comes before the outcome and counts');
  });

  it('has no missing-baseline line when every baseline exists', () => {
    const summary = buildFailureAnalysisSummary([row({ errorMessage: clip })]);
    assert.equal(summary.missingBaselineNotice, null);
    assert.doesNotMatch(renderFailureAnalysisMarkdown(summary), /baseline images do not exist/);
  });
});
