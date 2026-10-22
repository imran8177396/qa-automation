# Engine Structure — single flowchart document

This is the **one map** of the live pipeline and the Website Intelligence Engine. Open it in Cursor to render the diagrams.

Single command:

```bash
npm run qa:all -- --url "https://example.com"
```

Source: `scripts/run-all.ts`, `scripts/orchestrator/stages.ts`, `scripts/orchestrator/phases.ts`, `scripts/intelligence/`. Nothing here invents a stage.

**Count (do not confuse these):**

| What people say | What the code actually has |
| --- | --- |
| Child-stage pipeline | **27** stages with current `qa.config.json` (24 always-present + smoke + regression + localization) |
| “26-stage” comment in `run-all.ts` | Stale label. Live `buildStages()` is 27 |
| Master QA report | **26 numbered sections** + appendices A–F (report outline, not spawn stages) |
| Named contract steps | **20** names; performance is listed twice (UI + JMeter) as one child |
| Orchestrator phases | **11** |
| Intelligence | **1 extra PLAN stage** (`intelligence`), not contract step 21 |

---

## 1. Combined flow — 27-stage pipeline with intelligence inside

```mermaid
flowchart TD
  start["npm run qa:all -- --url"] --> s1

  subgraph discover ["DISCOVER"]
    s1["1 preflight"] --> s2["2 dependencies"] --> s3["3 discovery"]
  end

  subgraph inventory ["INVENTORY"]
    s4["4 inventory"]
  end

  subgraph plan ["PLAN — Website Intelligence Engine sits here"]
    s5["5 intelligence<br/>audit → classify → plan"] --> s6["6 coverage-planning"]
  end

  subgraph execute ["EXECUTE — plan-aware skip"]
    s7["7 e2e"] --> s8["8 visual"] --> s9["9 responsive"] --> s10["10 cross-browser"]
    s10 --> s11["11 accessibility"] --> s12["12 api"] --> s13["13 performance"]
    s13 --> s14["14 security"] --> s15["15 seo"] --> s16["16 content"] --> s17["17 workflows"]
    s17 --> s18["18 smoke"] --> s19["19 regression"] --> s20["20 localization"]
  end

  subgraph after ["AFTER EXECUTE"]
    s21["21 collect"] --> s22["22 coverage"] --> s23["23 analyze"] --> s24["24 retest"]
    s24 --> s25["25 allure"] --> s26["26 playwright-reports"] --> s27["27 report"]
  end

  s3 --> s4 --> s5
  s6 --> s7
  s20 --> s21
  s27 --> master["MASTER-QA-REPORT<br/>section 8 = intelligence"]
  master --> verdict["PASS / FAIL / BLOCKED from evidence"]
```

Stages 18–20 exist only because `qa.config.json` currently has `tests.smoke`, `tests.regression`, and `tests.localization` enabled. If those flags are false, they are omitted and the list is **24** children (1–17 then collect…report).

---

## 2. Numbered 27-stage table (live default)

| # | Stage key | Phase | Script |
| --- | --- | --- | --- |
| 1 | preflight | DISCOVER | `scripts/preflight.ts` |
| 2 | dependencies | DISCOVER | `scripts/run-dependencies.ts` |
| 3 | discovery | DISCOVER | `scripts/discover.ts` |
| 4 | inventory | INVENTORY | `scripts/orchestrator/generate-inventory.ts` |
| 5 | **intelligence** | **PLAN** | **`scripts/run-intelligence.ts`** |
| 6 | coverage-planning | PLAN | `scripts/planning/write-planned-checks.ts` |
| 7 | e2e | EXECUTE | `scripts/run-playwright-e2e.ts` |
| 8 | visual | EXECUTE | `scripts/run-visual.ts` |
| 9 | responsive | EXECUTE | `scripts/run-responsive.ts` |
| 10 | cross-browser | EXECUTE | `scripts/run-cross-browser.ts` |
| 11 | accessibility | EXECUTE | `scripts/run-accessibility.ts` |
| 12 | api | EXECUTE | `scripts/run-api.ts` |
| 13 | performance | EXECUTE | `scripts/run-performance.ts` (UI + JMeter liveness; one child) |
| 14 | security | EXECUTE | `scripts/run-security.ts` |
| 15 | seo | EXECUTE | `scripts/run-seo.ts` |
| 16 | content | EXECUTE | `scripts/run-content.ts` |
| 17 | workflows | EXECUTE | `scripts/run-workflows.ts` |
| 18 | smoke | EXECUTE | `scripts/testing/run-smoke-tests.ts` (opt-in, enabled now) |
| 19 | regression | EXECUTE | `scripts/testing/run-regression.ts` (opt-in, enabled now) |
| 20 | localization | EXECUTE | `scripts/testing/run-localization.ts` (opt-in, enabled now) |
| 21 | collect | NORMALIZE RESULTS | in-process (`script: null`) |
| 22 | coverage | COVERAGE | `scripts/coverage.ts` |
| 23 | analyze | FAILURE ANALYSIS | `scripts/analyze-failures.ts` |
| 24 | retest | RETEST | `scripts/retest.ts --automation-only` |
| 25 | allure | REPORT | `scripts/reporting/generate-allure-report.ts` |
| 26 | playwright-reports | REPORT | `scripts/reporting/report-playwright.ts` |
| 27 | report | REPORT | `scripts/reporting/generate-final-report.ts` |

After stage 5 writes `reports/intelligence/execution-plan.json`, execute stages 7–20 consult that plan. Unselected stages are `BLOCKED` / `NOT_EXECUTED` with a reason. Safety, coverage, and reporting (1–4, 21–27, and intelligence itself) are never plan-skipped.

---

## 3. Website Intelligence Engine (stage 5, same document)

```mermaid
flowchart TD
  s4[Stage 4 inventory] --> art[Load discovery artifacts<br/>missing files stay null]
  art --> audit[Audit completeness]
  audit --> pageKind[Classify page kinds]
  pageKind --> siteType[Classify website type]
  siteType --> refresh{Public vs merged<br/>new OBSERVED?}
  refresh -->|yes| regen[Regenerate execution plan]
  refresh -->|no| plan[Plan modules]
  regen --> plan
  plan --> valid[Validate plan]
  valid --> write[Write reports/intelligence/*]
  write --> s6[Stage 6 coverage-planning]
  write --> skip[Stages 7–20 consult the plan]
```

### Decision rule (inside stage 5)

```mermaid
flowchart TD
  type[Website type] --> relevant{Relevant?}
  relevant -->|no, and no OBSERVED feature| na[NOT_APPLICABLE]
  relevant -->|yes, or OBSERVED capability| cap{Capability OBSERVED?}
  cap -->|NOT_FOUND| na
  cap -->|uncertain| nt[NOT_TESTED]
  cap -->|OBSERVED or baseline| pre{Prerequisites met?}
  pre -->|missing config| rc[REQUIRES_CONFIGURATION]
  pre -->|missing authorize| blk[BLOCKED]
  pre -->|met| safe{Safety permits?}
  safe -->|destructive / heavy unauthorized| blk
  safe -->|permitted| impl{Runner exists?}
  impl -->|no| nt
  impl -->|yes| sel[SELECTED = planned]
  sel --> ev[Actual stage 7–27 evidence]
  ev --> pass[PASS / FAIL / BLOCKED / NOT_TESTED]
```

Website classification determines which tests are **relevant**. Discovered capabilities determine which tests are **applicable**. Prerequisites determine whether they can **run**. Safety determines whether they are **permitted**. Actual evidence determines the **result**.

- Ecommerce type does **not** run payment tests without OBSERVED payment integration, a sandbox/safe plan, and authorization.
- Corporate type **does** keep authentication / portal modules when a login form or dashboard is OBSERVED.
- SELECTED is planned. It is not tested and not PASS.

---

## 4. Discovery inside stage 3

```mermaid
flowchart TD
  pub[Public discovery] --> detect[Auth detection]
  detect --> need{Login form OBSERVED?}
  need -->|no| merge[Public inventory]
  need -->|yes| creds{Credentials usable?}
  creds -->|no| publicOnly[Public testing continues<br/>protected BLOCKED]
  creds -->|yes| login[Login + verification]
  login --> authCrawl[Authenticated discovery]
  authCrawl --> merge[Merge inventories]
  publicOnly --> s4[Stage 4 inventory]
  merge --> s4
  s4 --> s5[Stage 5 intelligence]
```

---

## 5. Planned vs executed (stages 7–20 vs 5)

```mermaid
flowchart LR
  s5[Stage 5 execution-plan.json] --> sel[SELECTED modules]
  s5 --> hold[NOT_APPLICABLE / NOT_TESTED / BLOCKED / REQUIRES_CONFIGURATION]
  sel --> stage{Matching execute stage ran?}
  stage -->|PASS / FAIL / PARTIAL / RECORDED| tested[Result from evidence]
  stage -->|not run| notTested[NOT_TESTED]
  hold --> reason[Reason recorded]
  reason --> report[Master report section 8]
  tested --> report
  notTested --> report
```

---

## 6. Eleven phases (same 27 stages grouped)

```mermaid
flowchart TD
  p1[1 DISCOVER — stages 1–3] --> p2[2 INVENTORY — stage 4]
  p2 --> p3[3 PLAN — stages 5–6 intelligence + coverage-planning]
  p3 --> p4[4 SELECT ENABLED TEST ENGINES]
  p4 --> p5[5 EXECUTE — stages 7–20]
  p5 --> p6[6 NORMALIZE — stage 21 collect]
  p6 --> p7[7 ASSERTIONS — quality gate]
  p7 --> p8[8 COVERAGE — stage 22]
  p8 --> p9[9 FAILURE ANALYSIS — stage 23]
  p9 --> p10[10 RETEST — stage 24]
  p10 --> p11[11 REPORT — stages 25–27]
```

---

## 7. Master report 26 numbered sections (not spawn stages)

These are report chapters, not `buildStages()` children.

1. Executive summary  
2. Key findings  
3. QA execution information  
4. Test scope and environment  
5. Application discovery  
6. Authentication  
7. Coverage  
8. **Website classification and QA strategy** (intelligence)  
9–20. Domain results (UI, responsive, cross-browser, visual, a11y, API, correlation, performance, security, SEO, content, workflows)  
21–26. Defects, failure analysis, retest, recommendations, coverage matrix, release quality  

Then appendices A–F.

---

## What this engine must not do

- Invent pages, APIs, credentials, or results
- Treat skipped, blocked, or unknown as PASS
- Treat SELECTED as tested
- Run heavy JMeter or live payments without authorization
- Submit forms or click destructive controls in generated checks

---

## 8. Capabilities inside existing stages (not new stages)

| Capability | Stage | Default |
| --- | --- | --- |
| Authentication (detect, verify, merge) | 3 Discovery | When a login form is observed |
| Exploratory scenarios | 6 Coverage planning, then e2e `@exploratory` | Bounded; not official coverage |
| OWASP ZAP | 16 Security (`run-security.ts`) | Off until `security.zap.enabled` and `authorized` |
| Failure recovery | 23 Analyze, then 24 Retest | One attempt; original FAIL kept |
| Effectiveness lab | Opt-in only | Off (`tests.effectiveness.enabled`) |
| PDF | 27 Report | Written beside `MASTER-QA-REPORT.html` |

Table text in the master report wraps to the next line when it does not fit. Words are not cut off at the page edge.
