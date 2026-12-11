# Engine acceptance report

**Date:** 2026-10-17  
**Repository:** `d:\SQA\qa-automation`  
**Status:** Not accepted. The automated suite did not pass.

This report does not treat a successful compile as completion. There is no SQL database in this repository, so there is no database migration.

## Tests executed

Command:

```text
npm run test:unit
```

That command runs `node --import tsx --test` on every `*.test.ts` file under `scripts/` and `tests/seo/`. It is the synthetic unit suite. `npm run test:regression` was not given `--execute`. In this repository that command plans the unit suite and does not, by itself, run API or end-to-end tests.

| Result | Count |
| --- | --- |
| Tests | 1915 |
| Passed | 1912 |
| Failed | 3 |
| Skipped | 0 |
| Exit code | 1 |
| Duration | 44.9 seconds |

`npx tsc --noEmit` was run during Phases 1–8 and exited 0 at those times. That is not this acceptance result.

### The three failures

| Test | File | What failed |
| --- | --- | --- |
| observes logout on authed fixture without inventing login fields | `scripts/auth/page-detection.test.ts` | `collectAuthPageEvidence` reported `logoutOrSignOutControl` false on `fixtures/site/authed.html`. Expected true. |
| run-seo writes results.json with the same unique findings as summary | `scripts/run-seo.test.ts` | The test requires the source text `collectSeoFindings`. `scripts/run-seo.ts` now calls `runProfessionalSeo` and `tallySeoFindings`. |
| source does not contain stryker import | `scripts/testing/mutation/mutation.test.ts` | `package.json` contains `@stryker-mutator/core`. The test requires that name to be absent. |

These three checks were already in the suite. Phases 1–8 did not edit those three files. A limited fix for each is listed under remaining blockers. They were not changed during this audit.

### Earlier real executions (not this unit run)

These are not the same denominator as the unit suite or as each other.

| Run | Command | Outcome |
| --- | --- | --- |
| Phase 0 diagnostic pack `QA-Automation_2026-10-15_21-18-20_PKT` | Prior `qa:all` against `https://www.schiwopakistan.com/` | Quality gate FAIL. Executive cards mixed inventory counts (Passed 2, Failed 1193) with an execution pass rate of 57.4%. |
| Phase 3, 2026-10-17 | `npm run test:e2e` against the same site | Exit 1. 16 passed, 5 failed. Generated checks `NOT_EXECUTED` because `reports/discovery/planned-checks.json` was absent. |
| Phase 3, 2026-10-17 | `npm run test:e2e:cross-browser` | Exit 1. 7 passed, 5 failed. No `browserContext.newPage` closed-browser error in that output. |

No second full `qa:all` was run after the metrics change, so there is no comparable before-and-after product pass rate from two complete orchestrator runs.

## Coverage of the requested acceptance areas

These files were part of the unit suite above. Their individual pass/fail is not separated from the 1912/3 totals.

| Area | Tests already in the suite |
| --- | --- |
| Project and target isolation | `scripts/core/target-policy/isolation.test.ts`, `scripts/core/platform/platform.test.ts` |
| Result normalization and status mapping | `scripts/core/results/mapping.test.ts`, `outcome.test.ts`, `summary.test.ts`, `from-engine.test.ts` |
| Browser lifecycle and worker failures | `scripts/playwright/lifecycle.test.ts` |
| Retry and retest | `scripts/playwright/attempts.test.ts`, `scripts/retest/lifecycle.test.ts`, `scripts/retest/preserve.test.ts`, `scripts/defects/lifecycle.test.ts` |
| Metrics and reconciliation | `scripts/metrics/metrics.test.ts` |
| Release-gate determinism | `scripts/metrics/metrics.test.ts`, `scripts/orchestrator/quality-gate.test.ts` |
| Finding and artifact traceability | `scripts/reporting/findings-catalog.test.ts` |
| Missing modules and unavailable dependencies | `scripts/lib/qa-report/master-report-model.test.ts` |
| Responsive and visual finding completeness | `scripts/lib/qa-report/module-findings.test.ts` |
| HTML, PDF, and JSON consistency | `scripts/reporting/findings-catalog.test.ts`, `scripts/lib/qa-report/master-report-model.test.ts` |
| CI/CD result and exit codes | `scripts/ci/plan.test.ts` |
| Secret redaction | `scripts/metrics/metrics.test.ts` does not cover redaction. Redaction is covered by `scripts/core/safety-policy` tests and the master-report authentication test, which were inside this same unit run. |

## Features implemented (Phases 1–8)

| Phase | What landed |
| --- | --- |
| 1 | Canonical result store `canonical-results/v1`. Historical statuses stay on the attempt. Product failure requires an assertion and evidence. Master Passed / Failed / Pass Rate come from that store when it exists. |
| 2 | Target policy. Demo POM specs and the fixture session-lifecycle spec do not write into a product run. Conflicting target sources fail preflight. |
| 3 | Browser lifecycle errors are not product failures. Teardown text no longer overrides the step that timed out. Retries are capped. A later pass does not erase an assertion failure. |
| 4 | `scripts/metrics/` computes product pass rate, product execution coverage, requirement coverage, environment failure rate, and flaky-test rate. Zero denominators are `NOT_MEASURED`. Release policy `release-policy/v1` is deterministic. |
| 5 | Findings catalog, integrity check before master publication, separate executive HTML/JSON, and filters on the findings section. |
| 6 | Defect lifecycle file separate from the original FAIL. Flaky detection needs at least two observations and the configured minimum (default 3). |
| 7 | Responsive and cross-browser reports read `findings.json` when the summary has counts but no rows. Missing visual baselines are `BASELINE_MISSING` unless `visual.requireMissingBaseline` is true. |
| 8 | CI trigger plan, machine-readable `ci-outcome/v1`, webhook/manual workflow, and trend comparison that refuses different metric definitions. |

## Files changed

The phase work is uncommitted. The main new areas are:

- `scripts/core/results/`
- `scripts/core/target-policy/`
- `scripts/playwright/lifecycle.ts`, `scripts/playwright/attempts.ts`
- `scripts/failures/execution-category.ts`
- `scripts/metrics/`
- `scripts/reporting/findings-catalog.ts`, `report-integrity.ts`, `executive-report.ts`, `findings-html.ts`
- `scripts/defects/lifecycle.ts`
- `scripts/visual/baseline-outcome.ts`
- `scripts/lib/qa-report/module-findings.ts`
- `scripts/ci/`, `scripts/quality/dashboard.ts`
- `.github/workflows/qa-webhook.yml`
- `qa.config.json` (`targetPolicy`, `releasePolicy`, `flakyDetection`, `visual.requireMissingBaseline`)

Persistence remains JSON files under `reports/`. There is no database migration.

## Before and after

The 2026-10-15 master report is not comparable to the metrics service. Its Passed card was inventory `TESTED` (2) and its Pass Rate card was an execution rate (57.4%). The metrics service defines product pass rate as `PASSED ÷ (PASSED + FAILED_PRODUCT)` and prints the denominator. No later `qa:all` produced a second master report under that definition, so no numeric delta is claimed.

The 2026-10-17 e2e and cross-browser runs are Playwright execution counts on `https://www.schiwopakistan.com/`. They are not a product pass rate and they are not coverage.

## Remaining blockers

1. **Unit suite exit 1.** Three tests failed, listed above. Limited fixes, not a rewrite:
   - Logout control: inspect `fixtures/site/authed.html` and `collectAuthPageEvidence`. Do not mark the check passed by deleting the assertion.
   - SEO source test: point `scripts/run-seo.test.ts` at `tallySeoFindings` / `runProfessionalSeo`, or restore a single writer if both paths are required. Do not invent SEO findings.
   - Stryker guard: either remove `@stryker-mutator/core` from `package.json` or change the test so it forbids importing Stryker from test runners while allowing the declared devDependency. Do not pretend the dependency is absent.
2. **No accepted full-pipeline run.** `qa:all` was not re-run after Phases 1–8.
3. **Generated checks on the 2026-10-17 e2e run** were `NOT_EXECUTED` because the discovery plan file was absent.
4. **Schiwo functional failures that did run** were product assertions on social-link `rel` and accessible names, plus `page.goto` timeouts on Chromium and Firefox. Those are not closed.

## Limitations

- JSON file storage. Uniqueness is enforced in process, not by a database constraint.
- Desktop WebKit is not iOS Safari. Chromium is not Android Chrome. Responsive viewports are emulated.
- Automated accessibility is not a WCAG certification. Manual assistive-technology review is `NOT_EXECUTED`.
- Security checks are observational. They are not a penetration test.
- SEO is not a ranking audit.
- `qualityGate.blockRelease` remains false. `release-policy/v1` has no thresholds, so its decision is `NOT_CONFIGURED`, which is not a product pass.
- Accessibility and responsive Playwright configs still force `trace: 'off'` because earlier runs hung during trace teardown.
- Jenkins files under `jenkins/` are pipeline source. This audit did not run a Jenkins controller.
- The new webhook workflow was not executed.

## Features not implemented

- A SQL or other database for results.
- Real-device or device-cloud browsers.
- A full manual WCAG audit workflow with recorded screen-reader sessions.
- Authorized active security testing.
- Automatic confirmation of a root cause. Unconfirmed causes stay hypotheses.
- Change-impact regression selection (`change-based` and `risk-based` regression modes return not implemented).
- A second comparable `qa:all` metrics baseline.

## Manual verification still required

- Re-run `npm run qa:all -- --url=<the site under test>` and compare `reports/orchestrator/metrics.json` with `EXECUTIVE-QA-REPORT.html` and `MASTER-QA-REPORT.html` for that same run.
- Confirm social-link and home-page failures on `https://www.schiwopakistan.com/` in a browser.
- Confirm a demo-profile run is the only run that executes `home.spec.ts` and `login-fields.spec.ts`.
- Confirm `reports/auth/session-lifecycle.json` is not rewritten by the fixture self-check during a product run.

## Deployment and rollback

This repository is the test framework, not the site under test. Nothing was deployed.

Rollback of the uncommitted phase work is a normal git discard of those files, or a revert commit if they are committed later. Do not delete `reports/history`. `qa:clean` does not remove history. Original failure files copied under `reports/retest/original/` must stay if a retest has been run.
