# ENGINE AUDIT — Professional SQA Automation Engine

**Phase:** 0 (audit only)  
**Date:** 2026-10-17  
**Repository:** `d:\SQA\qa-automation`  
**Diagnostic example:** `reports/history/QA-Automation_2026-10-15_21-18-20_PKT/MASTER-QA-REPORT.{html,json}`  
**Application under test in that run:** `https://www.schiwopakistan.com/`  
**Overall status in that report:** `FAIL` / quality gate `FAIL`  
**This phase did not modify production code and did not execute `npm` test commands.** Inspection was source plus on-disk artifacts.

---

## 1. Current architecture and execution flow

### 1.1 What this engine is

A TypeScript / Node 18+ QA platform. Single source of configuration is `qa.config.json` (URLs, Playwright, Postman, JMeter, discovery, intelligence, opt-in engines, report sign-off). Secrets stay in env / `utils/env`. Cursor rules under `.cursor/rules/` are guidance only and are not runtime dependencies.

Primary entry points:

| Command | Script | Role |
| --- | --- | --- |
| `npm run qa:all -- --url <url>` | `scripts/run-all.ts` | Full orchestrator. Cleans current-run artifacts, then runs child stages through MASTER-QA-REPORT. |
| `npm run qa:test -- <url>` | `scripts/run-qa-test.ts` | Discovery-driven slice (discover → inventory → plan → execute generated checks → enterprise report). |
| `npm run discover -- <url>` | `scripts/discover.ts` | Crawl + inventories. |
| `npm run intelligence` | `scripts/run-intelligence.ts` | Audit → classify → strategy from existing discovery artifacts. Does not crawl. |
| `npm run coverage` | `scripts/coverage.ts` | Coverage calculation from inventory + evidence. |
| `npm run report:master` / `report:final` | `scripts/reporting/` | MASTER and five-layer reports. |
| `npm run test:unit` | `scripts/testing/run-unit-tests.ts` | Node test runner over `scripts/**/*.test.ts`. |

Target URL resolution (product UI) is `resolveWebsiteTarget` / `resolveUiTarget()`:

`--url` / `QA_PLAYWRIGHT_BASE_URL` / `QA_WEBSITE_URL` → `qa.last-target.json` → `playwright.baseURL` (only if set) → `urls.website`.

`qa.config.json` currently has `"urls.website": ""` and `"urls.api": ""`. A product run without `--url` / env / last-target has no live origin in config.

### 1.2 Orchestrator

`buildStages()` in `scripts/orchestrator/stages.ts` emits the live child-process list. Default config currently yields **27 children**: 20 named contract keys (`scripts/orchestrator/contract-flow.ts`) plus extras (dependencies, intelligence, content, workflows, collect) and enabled opt-ins (smoke, regression, localization).

Conceptual maps (not extra processes):

- 11 phases: DISCOVER → INVENTORY → PLAN → SELECT ENABLED TEST ENGINES → EXECUTE → NORMALIZE → ASSERTIONS → COVERAGE → FAILURE ANALYSIS → RETEST → REPORT (`scripts/orchestrator/phases.ts`).
- Intelligence is PLAN-phase stage `intelligence` (child 5), **not** contract step 21.
- MASTER-QA-REPORT has **26 numbered sections** plus appendices A–F (`MASTER_SECTION_DEFS` in `scripts/lib/qa-report/master-report-model.ts`). Section count ≠ child-process count.

`qa:all` loop (`scripts/run-all.ts`):

1. `qa:clean` (allowlisted current-run dirs only; `reports/history` is protected).
2. Resolve URL, persist last-target, apply runtime env / execution identity.
3. For each stage: skip reason (config + plan-aware `withPlanSkip`), execution gate, spawn, or in-process collect.
4. `security` / `seo` / `content` share `parallelGroup: 'page-scan'`.
5. `--fail-fast` stops remaining **execution** stages; collect + coverage + analyze + retest + reports still run.
6. Archive to `reports/history/<executionId>/modules/`.
7. Generate MASTER-QA-REPORT into the history folder.
8. Print intelligence briefing + quality gate + stage table.

Intelligence PASS is a planner/audit status. It is not a website PASS (`scripts/intelligence/engine.ts` `statusReason`).

### 1.3 Lifecycle of one generated UI check (source of truth chain)

Example: a discovery-planned visibility check on a crawled page.

1. **Discover** — `scripts/discovery/run-discover.ts` → `runPhasedDiscovery`. Writes `reports/discovery/discovery.json` (pages, auth attempt, `authenticationDiscovery`). Also page-map / UI inventory under `discovery/` and `reports/discovery/inventory.json`.
2. **Inventory** — `scripts/orchestrator/generate-inventory.ts` plus `scripts/inventory/` / `scripts/discovery/inventory.ts`. Inventory items have `kind`, locators, visibility, risk labels.
3. **Intelligence (optional)** — `scripts/intelligence/engine.ts` reads discovery artifacts, writes `site-classification.json`, `execution-plan.json`. Module decisions: SELECTED / NOT_APPLICABLE / NOT_TESTED / BLOCKED / REQUIRES_CONFIGURATION. Five-layer gate: type = relevant; capabilities = applicable; prerequisites = runnable; safety = permitted; evidence = result.
4. **Plan** — `scripts/planning/write-planned-checks.ts` → `reports/discovery/planned-checks.json` / `ui-checks.json`. Safety (`scripts/core/safety-policy.ts`) default-denies generated submits and state-changing clicks. Unsafe items are BLOCKED / NOT_TESTED / REQUIRES_CONFIGURATION with a reason.
5. **Generate** — planned checks become Playwright tests in `tests/e2e/generated/discovery-checks.spec.ts`.
6. **Execute** — `scripts/run-playwright-e2e.ts` → `scripts/runners/playwright.ts`. Playwright `baseURL` = resolved target. JSON/HTML/Allure under `reports/playwright/<suite>/`. Suites do not share one `results.json`.
7. **Normalize / collect** — `scripts/orchestrator/collect.ts`, `suite-rollup.ts`.
8. **Coverage** — `scripts/coverage/run-coverage.ts` loads inventory + `scripts/coverage/evidence.ts` (Playwright suite summaries and other engine summaries) → `applyEvidence` → `calculateCoverage` → `reports/coverage/coverage.json`.
9. **Failure analysis** — `scripts/analyze-failures.ts` → `reports/failures/summary.json` (owner classes APPLICATION / AUTOMATION / BROWSER / …). Original FAIL is preserved.
10. **Retest** — `scripts/retest.ts`. `qa:all` passes `--automation-only`. Original failures copied aside; retest does not erase them.
11. **Report** — enterprise five-layer (`scripts/lib/qa-report/enterprise-*.ts`) and MASTER (`buildMasterReportModel`). History pack is the durable evidence folder.

Hand-written specs (`tests/e2e/*.spec.ts`) and engine suites (visual, responsive, a11y, API, security, SEO, content) join at step 6 with their own runners and `reports/<engine>/summary.json`.

### 1.4 Playwright runtime (as configured)

From `playwright.config.ts` + `qa.config.json`:

- Projects: Chromium, Firefox, WebKit (`engineProjects()`). Caveat in config: WebKit ≠ iOS Safari; Chromium ≠ Android Chrome.
- `fullyParallel: true`.
- `workers`: 2 locally (`playwright.workers`); 1 on CI.
- Retries: `qa.config.json` has no `playwright.retries` → local 0, CI 2.
- `testIdAttribute`: `data-test`.
- Product `testIgnore`: visual/responsive/a11y/workflows/performance globs, plus `playwrightProductSpecIgnore()` (`home.spec.ts`, `login-fields.spec.ts`; `example.spec.ts` ignored unless loopback).
- Session: optional `storageState` via `playwrightSessionUseOptions` when `QA_AUTH_USE_SESSION` is set.

### 1.5 Report generators

| Output | Writer | Source |
| --- | --- | --- |
| MASTER-QA-REPORT.html/.json/.pdf | `scripts/reporting/generate-master-report.ts`, `master-report-html.ts`, `write-report-pdf.ts` | History folder + module JSON |
| Five-layer Word/HTML/PDF/JSON | `enterprise-model.ts`, `enterprise-html.ts`, `enterprise-docx.ts`, `enterprise-pdf.ts` | Current-run `reports/` + `docs/templates/qa-test-results.format.json` |
| Canonical markdown | `scripts/reporting/generate-final-report.ts` | `reports/summary/final-qa-report.md` |
| Allure | `scripts/reporting/generate-allure-report.ts` | `reports/allure/` |
| Playwright HTML | per-suite HTML reporter | `reports/playwright/<suite>/html` |
| Coverage MD/JSON | `scripts/coverage/` | `reports/coverage/` |
| CSV | not a first-class MASTER export | — |
| Quality checks | `scripts/lib/qa-report/quality-checks.ts` | `reports/quality/quality-checks.json` |

CI: `.github/workflows/qa-automation.yml` (PR: unit/smoke/API/critical E2E/a11y/security-light — **not** `qa:all`). Regression and heavy JMeter are separate workflows. `jenkins/` is pipeline **source** only.

---

## 2. Source of truth for every metric

Do not treat the executive KPI strip as one formula. Official definitions live in `scripts/coverage/calculate.ts`, `scripts/coverage/formula.ts`, `scripts/lib/pass-rate.ts`, and `buildKpiSnapshot()` in `scripts/lib/qa-report/master-report-summary.ts`.

| Metric shown in MASTER | Official meaning | Source artifact | Formula |
| --- | --- | --- | --- |
| **Total Tests** | `testableItems` | `coverage.json` `totals.testableItems` | Inventory items with ≥1 `executable` scenario. **Not** a Playwright test count. |
| **Executed** | `testedItems` / covered items | `totals.testedItems` | Items with status TESTED **or** FAILED. |
| **Passed** | `testedCount` | `totals.testedCount` | Items with status **TESTED only**. FAILED items are not “passed”. |
| **Failed** | `failedCount` | `totals.failedCount` | Items with status FAILED (still **covered**). |
| **Blocked** | `blockedCount` | `totals.blockedCount` | Outside the testable denominator. `scopeItems = testableItems + blockedCount`. |
| **Not Tested** | `uncoveredItems` | `totals.uncoveredItems` | Status UNCOVERED. |
| **Coverage %** | `itemCoveragePercent` | `totals.itemCoveragePercent` | `(TESTED + FAILED) ÷ testableItems`. FAILED still counts as covered. |
| **Pass Rate %** | `passRatePercent` | `totals.passRatePercent` via `uiExecutionPassRate` | `passedExecutions ÷ (passedExecutions + failedExecutions)`. Skipped executions excluded. **Not coverage.** |
| **passedExecutions / failedExecutions** | Playwright (and other) execution rows | `calculateCoverage` evidence filter | Count of evidence rows with `executed && status PASS/FAIL`. |
| Quality gate | `determineQualityGate` | suite rollup + `quality-checks.json` | FAIL if required suite FAIL/PARTIAL/WARNING/BLOCKED/NOT_EXECUTED/REQUIRES_CONFIGURATION, or blocking quality-check FAIL. WARNING is never PASS. a11y/security/SEO FAIL cannot yield overall PASS. |
| Engine stage status | child exit + `skippedResult` | `reports/orchestrator/summary.json` | PASS / FAIL / PARTIAL / RECORDED / NOT_EXECUTED / BLOCKED. |
| SEO overallStatus | `scripts/seo/score.ts` `categoryStatus` | `reports/seo/summary.json` | Any case with status UNKNOWN forces overall UNKNOWN even if `passed: true`. |
| Authentication section | `buildAuthenticationSectionBody` | discovery auth + orchestration + `authentication-coverage` + session-lifecycle | Multiple fields; see defects. |

Identity check recorded in the diagnostic MASTER:

- Official: `testableItems = TESTED + FAILED + UNCOVERED` → 1396 = 2 + 1193 + 201. **Holds.**
- Requested four-way `Passed + Failed + Blocked + Not Tested` = 1423 ≠ 1396. The report **discloses** this (`fourWayEqualsTotalTests: false`). BLOCKED is intentionally outside testable.

`assertNoConflictingRates` only compares labelled rates that share a **scope string**. Mixing inventory “Passed” with execution pass-rate percent does not trip that check.

---

## 3. Existing modules and real implementation status

Status vocabulary: **Implemented** = runner + artifacts exist and ran or have unit tests. **Partial** = implemented but wiring/honesty gaps. **Opt-in / off** = code exists, `qa.config.json` `tests.*.enabled` is false. **Not a product AUT check** = fixture-only or sample-site leftover.

| Area | Implementation | Evidence |
| --- | --- | --- |
| Preflight | Implemented | `scripts/preflight.ts`; diagnostic stage PASS. |
| Dependencies / secrets QA | Implemented | `scripts/run-dependencies.ts`; diagnostic PASS. |
| Discovery crawl | Implemented | Playwright crawler, robots/sitemap, maxPages=20; 20 pages in diagnostic `discovery.json`. |
| Auth detection / orchestration | Implemented | `scripts/auth/*`, `authentication-integration.ts`. Diagnostic: Case 1 — No authentication. |
| Inventory | Implemented | `inventory.json` present (437 KB in archive). |
| Intelligence (audit/classify/strategy) | Implemented | `scripts/intelligence/`; `site-classification.json` primaryType `CORPORATE_INFORMATIONAL` (confidence 0.56). Engine status PASS ≠ website PASS. |
| Coverage planning / generated checks | Implemented | `write-planned-checks.ts`, `tests/e2e/generated/`. |
| Exploratory scenarios | Implemented, bounded | `scripts/exploration/`; not trusted regression. |
| Playwright UI/E2E | Implemented | Hand-written + generated. Diagnostic e2e PARTIAL exit 1. |
| Visual | Implemented (emulated) | `scripts/run-visual.ts`; PARTIAL. Baselines under `visual-baselines/`. |
| Responsive | Implemented (emulated viewports) | `scripts/run-responsive.ts`; FAIL, 94 failures. Not real devices. |
| Cross-browser | Implemented (desktop engines) | Chromium/Firefox/WebKit executed. PARTIAL. |
| Accessibility | Implemented (axe + keyboard) | FAIL. |
| API / Postman | Implemented runner; **not executed** on this AUT | Plan `api` NOT_APPLICABLE (no OBSERVED API feature). `urls.api` empty. Collection still documents `/posts` JSONPlaceholder-shaped requests. Archive missing `postman/report.json`. |
| UI performance + JMeter liveness | Implemented | Stage RECORDED, exit 1. Liveness does not map to PASS (`jmeterEvidenceStatus`). Heavy profiles blocked without `--authorize-heavy`. |
| Lighthouse | Partial / light | `reports/lighthouse/summary.json` exists (small). |
| Security QA | Implemented (QA-level, not pentest) | PARTIAL. ZAP `enabled: false`, `authorized: false`. |
| SEO | Implemented | Orchestrator stage PASS; summary `passed: true` but `overallStatus: UNKNOWN`. |
| Content | Implemented | FAIL. |
| Workflows / UI+API correlation | Implemented runner; **not executed** | Plan NOT_APPLICABLE for CORPORATE_INFORMATIONAL. |
| Smoke / regression / localization | Opt-in enabled | Diagnostic: smoke PASS, regression FAIL, localization PASS. |
| Integration, contract, DB, sanity, reliability, resilience, deployment, AI, multi-tenant, webhook, queue, property, mutation, effectiveness, race, backup, privacy | Code present, **disabled** | `qa.config.json` `tests.*.enabled: false`. |
| Failure analysis | Implemented | 1261 failures classified. |
| Retest | Implemented; **not executed** on this run | `--automation-only` selected 0 of 1261 (`NOTHING_TO_RETEST`). |
| Recovery proposals | Implemented beside analyze | `scripts/recovery/`. |
| Allure / Playwright HTML / final report | Implemented | Diagnostic allure + playwright-reports + report stages PASS. |
| MASTER QA REPORT | Implemented | HTML/JSON/PDF in history folder. |
| Quality checks | Implemented, incomplete | 14 PASS, 2 NOT_AVAILABLE (`tautological-assertions`, `cross-suite`). `qualityGates.enabled` / `blockRelease` are **false** in config. |
| Effectiveness lab | Opt-in off | `scripts/testing/effectiveness/`. |
| Site-specific Sauce Demo POM specs | Present, now ignored in product Playwright | `tests/e2e/home.spec.ts`, `login-fields.spec.ts` + `playwrightProductSpecIgnore()`. **Diagnostic run still executed them** (see defects). |
| Session-lifecycle Playwright spec | Implemented against **local fixture**, always | `tests/e2e/auth/session-lifecycle.spec.ts` starts `startFixtureServer()` and overwrites `reports/auth/session-lifecycle.json`. |

---

## 4. Confirmed defects and reproducible evidence

Diagnostic pack: `reports/history/QA-Automation_2026-10-15_21-18-20_PKT`. Numbers below are from that pack unless labelled “current source”.

### D1. Executive pass rate does not match executive Passed / Failed

**Evidence (MASTER JSON `summary.kpis` and section `executive-summary` fields):**

| Card | Value |
| --- | --- |
| Passed | 2 |
| Failed | 1193 |
| Coverage | 85.6% |
| Pass Rate | 57.4% |
| passedExecutions | 1658 |
| failedExecutions | 1230 |
| skippedExecutions | 25 |

Arithmetic that **does** hold:

- Coverage: (2 + 1193) / 1396 = 85.6%.
- Pass rate: 1658 / (1658 + 1230) = 57.4%.

Arithmetic a reader will try and that **does not** match the Pass Rate card:

- 2 / (2 + 1193) ≈ 0.17%, not 57.4%.

**Confirmed cause (source):** `buildKpiSnapshot()` maps:

- `passed` ← `totals.testedCount` (inventory TESTED items),
- `failed` ← `totals.failedCount` (inventory FAILED items),
- `passRatePercent` ← `totals.passRatePercent` (execution pass rate).

HTML then labels those as “Passed”, “Failed”, and “Pass Rate” in one KPI grid (`master-report-html.ts` `renderExecutive`). Definitions exist in `kpis.definitions` and a muted four-way note, but the cards themselves mix two denominators.

`quality-checks.json` in this pack: `pass-rate-conflict` **PASS** (“2 labelled rate(s)”). The check does not compare inventory counts to execution percent.

Also: `kpis.skipped` prefers `byStatus.SKIPPED` (0 inventory items) over `skippedExecutions` (25). Executive strip hides skipped; the JSON identity is still mixed.

### D2. Mixed application targets in one MASTER report

**Evidence:**

- Cover / `baseUrl`: `https://www.schiwopakistan.com/`.
- Coverage `targetMismatch`: **false** (seed host and Playwright base host both schiwopakistan).
- MASTER-QA-REPORT.json contains **168** `saucedemo` strings.
- Functional “Failed UI executions” sample row:

  - Scenario: `https://www.saucedemo.com/ login page loads through the LoginPage object @cross-browser`
  - Spec: `home.spec.ts`
  - Browser: `webkit`
  - Error: `Error: browserContext.newPage: Target page, context or browser has been closed`

- Authentication session-lifecycle artifact: `seedUrl` / `baseURL` = `http://127.0.0.1:52772` (fixture `login.html` / `authed.html`), same `executionId` as the Schiwo run.
- `tests/e2e/auth/session-lifecycle.spec.ts` **always** calls `startFixtureServer()` and writes `reports/auth/session-lifecycle.json` (current source).
- Quality check `suite-origin`: **PASS** (“No product suite origin differs from the configured base URL”). Titles and fixture lifecycle are outside that check.
- `qa.config.json` Postman requests are `/posts` resource shapes while `urls.api` is empty. API stage was NOT_EXECUTED for this AUT, so those paths did not appear as a third live origin in MASTER, but they remain a static second API contract in config.

**Current source (unverified by a new execute):** `playwrightProductSpecIgnore()` excludes `home.spec.ts` and `login-fields.spec.ts`; `home.spec.ts` `beforeEach` skips. That does **not** remove `tests/e2e/auth/session-lifecycle.spec.ts` from product e2e. This audit does not claim the Sauce Demo titles are gone from a new MASTER.

### D3. Conflicting authentication statuses

**Evidence from MASTER section 6 and supporting JSON:**

| Field | Value |
| --- | --- |
| Section display | N/A / `NOT_APPLICABLE` |
| Authentication Required | NO |
| Authentication Status | NOT_REQUIRED |
| Login Verification | NOT_APPLICABLE |
| Orchestration case | Case 1 — No authentication |
| Discovery `auth.attempted` | false — “No login form was observed on the seed page” |
| `authenticationDiscovery` length | 20 (all `PUBLIC_PAGE` in sampled rows) |
| Detection detail | “No authentication requirement was observed” **and** “Discovery auth rows: 20” |
| Login page URL | `https://www.schiwopakistan.com/` (homepage) |
| LOGIN_PAGE rows | 0 |
| Session validation | **PASS** — “Stored session granted access without repeating login.” |
| Session expiration | **PASS** — simulated expiry on fixture |
| Session lifecycle PASS count | 9 |
| Intelligence plan `authentication` / `session-lifecycle` | NOT_APPLICABLE (`login_form` NOT_FOUND) |
| Archived `modules/auth/orchestration.json` | **missing** (orchestration lives under `modules/discovery/authentication-orchestration.json`) |

**Confirmed causes (source):**

1. Login URL fallback: `auth?.loginPageUrl ?? loginPages[0]?.url ?? orchestration?.seedUrl` (`master-report-authentication.ts`). With 0 LOGIN_PAGE rows, the seed homepage is labelled “Login page URL”.
2. Session checkpoints are overwritten from whatever is in `session-lifecycle.json` (`applySessionLifecycleToCheckpoints`). That file was produced against the **fixture**, then applied to the Schiwo authentication section.
3. Planner said session-lifecycle NOT_APPLICABLE; e2e still ran the fixture spec because it is not plan-skipped at spec granularity.

`authRequired` fallback `Boolean(discovery?.authenticationDiscovery?.length)` would treat 20 public rows as “required” if coverage/orchestration flags were missing. This run had `authenticationRequired: false` on orchestration, so the section correctly said NO — the conflict is the PASS session rows, not the required flag.

### D4. Browser-context failures

**Evidence:** Functional failure row quoted in D2. Failure analysis: 1261 analyzed; owner class **BROWSER = 937**, APPLICATION = 308, AUTOMATION = 10, UNKNOWN = 4.

**Confirmed (classifier):** `scripts/failures/owner.ts` `BROWSER_TEXT` matches `browser has been closed` / `target closed`. Those errors are labelled BROWSER by regex, not by a proven Playwright engine bug.

**Not confirmed:** whether 937 are all the same teardown race. `fullyParallel: true` and `workers: 2` plus context reuse/`storageState` are plausible contributors (see hypotheses).

### D5. Responsive findings without detail rows

**Evidence (MASTER `responsive-testing`):**

- Failure count field: **94**
- Not applicable count: **2214**
- Viewports table: **4 rows** (desktop/laptop/tablet/mobile)
- Findings table: **0 rows**, `emptyReason`: “No responsive findings rows were present.”

**Confirmed cause (source):**

- `scripts/run-responsive.ts` writes counts and `findingsFile` on `summary.json`; the findings **array** is written to `reports/responsive/findings.json` (archive copy is 1.2 MB).
- `buildResponsive()` reads only `summary.findings ?? []`. `summary.json` has **no** `findings` key (`findingsLen` undefined).
- `empty-tables` quality check PASSes because the empty table still has `emptyReason`. Headline 94 failures therefore have no MASTER detail rows.

Cross-browser `summary.json` likewise has no `failures` array (`failures: undefined`) while `findingsFile` exists — same pattern risk for that section’s failure table.

### D6. Missing or disconnected execution artifacts

**Evidence:**

- Current-run `reports/` (after later clean): orchestrator/coverage/discovery/responsive/playwright/postman/failures/auth/intelligence/quality summaries **missing**. History pack remains.
- MASTER visual evidence paths are absolute current-run files, e.g. `D:/SQA/qa-automation/reports/visual/evidence/pages-visual-...png`. Those files are **absent** now; the same filenames exist under `history/.../modules/visual/evidence/`. `visual/summary.json` `evidenceDir` is the current-run path. `evidenceRef()` uses `existsSync` at report-build time; if current-run files still existed then, MASTER stored that path / a `..` escape, not a history-relative link. After `qa:clean`, HTML links break.
- API section: `reports/postman/report.json was not present` → NOT TESTED. Matches plan skip; still a hole in the pack.
- `modules/orchestrator/stages.json` missing (summary exists).
- `reports/summary.json` (reconciled tool-level) missing from archive.
- Quality checks `cross-suite` and `tautological-assertions` NOT_AVAILABLE (artifacts never written).
- `test-results/` (Playwright outputDir) is gitignored and not in `HISTORY_MODULE_KEYS`.

### D7. SEO stage PASS vs section UNKNOWN vs quality-gate SEO FAIL

**Evidence:**

- Orchestrator stage `seo`: **PASS** exit 0.
- `seo/summary.json`: `passed: true`, `failCount: 0`, `passCount: 160`, `warningCount: 1`, `overallStatus: "UNKNOWN"`.
- MASTER section `seo-qa`: display **UNKNOWN** (uses `summary.overallStatus`).
- Quality gate blockers include `SEO is FAIL (SEO + content stages)` — content stage FAIL is folded into the SEO gate line.

**Confirmed (score):** `categoryStatus()` returns UNKNOWN if **any** case has status UNKNOWN, before it considers WARNING or PASS (`scripts/seo/score.ts`). Orchestrator stage exit 0 / `passed: true` is a different signal than `overallStatus`.

### D8. Intelligence `classification.json` is not site classification

Archive `modules/intelligence/classification.json` is `{ generatedAt, pages, elements, byKind }` (page/element classifier). Site type is `site-classification.json` (`website-classification/v1`, `CORPORATE_INFORMATIONAL`). Easy to read the wrong file when auditing or wiring reports.

### D9. Static / sample API contract remains in config

`qa.config.json` `postman.requests` are documented `/posts` operations. `urls.api` is empty. For a corporate informational site the planner correctly marked API NOT_APPLICABLE. The collection is still a hardcoded second product contract if API is ever enabled without replacing requests.

---

## 5. Root-cause hypotheses (not confirmed)

Separated from section 4. Do not treat these as proven.

| ID | Hypothesis | Why unconfirmed |
| --- | --- | --- |
| H1 | Playwright `fullyParallel` + 2 workers causes mass `browserContext.newPage` after context close (especially WebKit). | One quoted error matches; 937 BROWSER labels are regex-wide. No isolated reproduction was run in this phase. |
| H2 | Optional `storageState` / shared auth context is closed while sibling tests still call `newPage`. | `playwrightSessionUseOptions` exists; this run’s orchestration did not enable protected testing. Need context options from that execute. |
| H3 | Generated-check volume (1193 FAILED inventory items) is mostly locator/`visible` mismatch on a JS-heavy site, mis-owned as BROWSER when the error string includes target closed during teardown. | Need a sample of the 937 messages, not only the owner rollup. |
| H4 | `contactUs` (1174 MASTER hits) came from a hardcoded social-links path. Discovery JSON in the archive has **no** `contactUs` string. | Strongly suggested by prior social-links code; this phase did not diff that spec against the Oct 15 generated suite. Current source uses discovery for contact routes. |
| H5 | `authRequired` fallback on `authenticationDiscovery.length` will flip public crawls to “auth required” if orchestration JSON is missing. | Not triggered in this pack (`authenticationRequired: false` present). Latent. |
| H6 | Quality gate `SEO is FAIL` is entirely content-stage bleed, not SEO UNKNOWN. | Gate detail says “SEO + content stages”; content was FAIL. Exact rollup mapping not traced line-by-line in this audit. |
| H7 | Inventory FAILED=1193 vs execution failed=1230 means ~37 execution fails did not match inventory items (or extra suite fails). | Counts differ; matching code in `coverage/match.ts` was not proven against this pack. |

---

## 6. Missing capabilities

These are gaps relative to a dependable, evidence-traced release decision — not a wish list of new product types.

1. **Single KPI identity in the executive UI** — cards must not mix inventory item counts with execution pass rate under the labels “Passed” / “Pass Rate” without the denominator on the card itself (`formatLabelledPassRate` already supports that for other reports).
2. **One AUT origin for every product artifact** — including session-lifecycle, leftover POM specs, Postman base, JMeter path, and report titles. Fixture self-checks must not write over product auth artifacts.
3. **MASTER detail rows from the file engines actually write** — `findings.json` / Playwright JSON, not a missing `summary.findings`.
4. **History-stable evidence links** — screenshots/traces relative to the history folder; `qa:clean` must not break MASTER HTML.
5. **Auth section that cannot show PASS session validation for a different origin** than the cover URL.
6. **Owner-class precision** — BROWSER vs APPLICATION vs AUTOMATION must not be almost entirely regex-on-teardown.
7. **Status vocabulary alignment** — stage exit, `passed` boolean, `overallStatus`, MASTER `displayStatus`, and quality-gate labels must not contradict without an explicit mapping table in the report.
8. **Cross-suite contradiction artifact** — `reports/quality/cross-suite.json` was not produced (`cross-suite` NOT_AVAILABLE). Mixed origins and auth PASS vs NOT_REQUIRED would be in scope for that check.
9. **API inventory from the AUT** — observed APIs from discovery vs committed JSONPlaceholder-shaped collection.
10. **Retest policy vs 1261 failures** — `--automation-only` with 10 AUTOMATION owners and 0 selected needs a disclosed rule (flaky-only vs all automation).
11. **CSV export / machine KPI schema** called out by some consumers — not present as a MASTER product.
12. **Real-device / real Safari / Android Chrome** — explicitly out of scope today; reports say so. Missing as coverage, not as a silent claim.
13. **Enabled quality gate that fails the process** — `qualityGates.enabled` and `blockRelease` are false. Gate is printed, not enforced as a release blocker in config.
14. **Current-run vs history SSOT** — after clean, only history is complete; some tools still read `PATHS.reports.*` current-run paths.

---

## 7. Recommended implementation order

Order is dependency-first. Each step should add regression tests and re-run **named** existing tests. Do not start a later step by claiming an earlier defect is gone without a new execute against the same AUT.

1. **Metric identity (executive KPI / pass rate)**  
   Stop presenting inventory TESTED/FAILED as “Passed/Failed” beside execution `passRatePercent`. Use labelled rates (`uiExecutionPassRate` / coverage definitions) on the cards. Extend `pass-rate-conflict` (or a new check) so mixed denominators fail the quality check. Highest leverage for “every metric reconciles”.

2. **Single-origin product run**  
   Exclude or fixture-gate `tests/e2e/auth/session-lifecycle.spec.ts` so it cannot overwrite product `reports/auth/session-lifecycle.json`. Keep POM specs out of product runs. Bind Postman/JMeter to `urls.api` / observed inventory, not a static `/posts` host. Re-execute `qa:all -- --url <AUT>` and grep MASTER for foreign hosts.

3. **Authentication section honesty**  
   Do not map fixture lifecycle PASS onto an AUT with `authenticationRequired: false`. Do not label seed URL as login page when LOGIN_PAGE rows = 0 (use NOT_AVAILABLE). Bind session-lifecycle origin to cover URL or mark NOT_APPLICABLE.

4. **Report artifact wiring**  
   MASTER responsive (and similar) tables read `findings.json` when `summary.findings` is absent. Evidence paths resolve inside the history folder. Archive module keys include whatever MASTER links.

5. **Failure classification + browser-context stability**  
   Reproduce `browserContext.newPage: ... has been closed` under workers=1 vs 2. Tighten owner rules so teardown is not 74% of the pie without a distinct `TEARDOWN`/`INFRASTRUCTURE` class. Do not weaken assertions to hide FAILs.

6. **Status reconciliation**  
   SEO `overallStatus` UNKNOWN vs stage PASS vs gate FAIL; retest NOTHING_TO_RETEST vs 1261 failures; intelligence `classification.json` naming. One mapping table in MASTER appendix.

7. **Coverage completeness**  
   201 UNCOVERED + 443 UNTESTABLE + 27 BLOCKED remain unexplained in the executive strip. Surface those as first-class, not only appendix.

8. **CI / gate policy**  
   Decide whether `qualityGates.enabled` should block; keep PR workflow honest (it is not `qa:all`). Do not claim Jenkins is a live controller.

---

## 8. Risks and dependencies

- **No new full `qa:all` in this phase.** Oct 15 MASTER is the diagnostic snapshot. Working-tree ignores for `home.spec.ts` are unproven in a fresh pack.
- **`qa:clean` deletes current-run modules.** Investigation must use `reports/history/...` or `--keep-artifacts`.
- **Safety policy** forbids generated destructive actions. Completeness of form/checkout coverage will stay BLOCKED/NOT_TESTED unless authorized handwritten tests exist. That is policy, not a silent skip.
- **Credentials:** Schiwo run had no login form; session PASSes still appeared via fixture. Enabling `QA_USERNAME`/`QA_PASSWORD` on a site without a form must not invent login.
- **Intelligence plan skip:** missing or leftover `execution-plan.json` must not skip execute stages (`discardLeftoverExecutionPlan` exists). Verify after planner changes.
- **Playwright browsers:** unit tests that launch Chromium fail with REQUIRES_CONFIGURATION if browsers are not installed. Do not read that as product FAIL.
- **Config `urls.website` empty:** last-target / `--url` is mandatory for a live AUT. CI defaults to loopback fixture `http://127.0.0.1:4173`.
- **Parallel page-scan (security/seo/content)** can finish with mixed statuses; rollup must not OR them into a fake PASS.
- **Report size:** this MASTER JSON is ~8 MB HTML ~6 MB PDF ~24 MB. Wiring findings arrays into MASTER will grow it further; pagination or “failures only” tables may be required without dropping evidence.
- **Legal/safety:** ZAP active scan stays off until `security.zap.enabled` and `authorized` are true. Heavy JMeter needs `--authorize-heavy` and allowlisted hosts.

---

## 9. Tests and verification performed in Phase 0

| Activity | Result |
| --- | --- |
| Static inspection of orchestrator, coverage, Playwright, MASTER model, auth, responsive runner, CI | Done (this document). |
| Read diagnostic MASTER-QA-REPORT.json / module JSON under the PKT history folder | Done. |
| `npm run typecheck` | **Not executed.** |
| `npm run test:unit` | **Not executed.** |
| `npm run qa:all` / any Playwright suite | **Not executed.** |
| Production code changes | **None.** |

Phase 0 is complete when this file is reviewed. Implementation starts only when Phase 1 is requested.
