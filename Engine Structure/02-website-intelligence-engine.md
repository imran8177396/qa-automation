# Website Intelligence Engine

The **single flowchart document** (pipeline + this engine) is [03-flowcharts.md](03-flowcharts.md). This file is extra detail.

Source: `scripts/intelligence/`, stage `intelligence` in `scripts/orchestrator/stages.ts`, runner `scripts/run-intelligence.ts`.

The engine **reads discovery artifacts**. It does not crawl again and does not execute UI/API/SEO suites.

A PASS on this engine means the audit and plan were written honestly. It is **not** a website pass.

## Where it sits

After **inventory**, before **coverage-planning**. Orchestrator phase: **PLAN**. It is an extra stage, not contract step 21.

```text
preflight → dependencies → discovery → inventory → intelligence → coverage-planning → execute …
```

## What one `qa:all` run asks it to do

1. Determine the website type from discovery evidence
2. Explain the classification
3. Select applicable modules (capabilities, prerequisites, safety — not type alone)
4. Let the orchestrator execute only permitted tests in order
5. Report what was not tested and why

Command briefing: `scripts/intelligence/command-briefing.ts`. Printed by `npm run intelligence`, `qa:test`, and the start/end of `qa:all`.

## Internal steps

| Step | Code | Output |
| --- | --- | --- |
| Load artifacts | `load-artifacts.ts` | discovery, page-map, UI, API, workflow inventories (missing = null) |
| Audit | `audit.ts` | `reports/intelligence/audit.json` |
| Page kinds | `classify.ts` | `reports/intelligence/classification.json` |
| Site type | `site-classify.ts` | `reports/intelligence/site-classification.json` |
| Public vs merged | `classification-refresh.ts` | `reports/intelligence/classification-refresh.json` |
| Page strategy | `strategy.ts` | `reports/intelligence/strategy.json` |
| Module plan | `plan-execution.ts` + `module-registry.ts` | `reports/intelligence/execution-plan.json` |
| Plan validation | `orchestrator-bridge.ts` | `reports/intelligence/plan-validation.json` |
| Readable report | `markdown.ts` | `reports/intelligence/intelligence.md` |

Public crawl also writes `reports/intelligence/public-classification.json` from discovery. After auth merge, classification and the plan are regenerated if OBSERVED capabilities changed.

## Decision rule

From `scripts/intelligence/decision-policy.ts`:

> Website classification determines which tests are **relevant**; discovered capabilities determine which tests are **applicable**; prerequisites determine whether they can **run**; safety policies determine whether they are **permitted**; actual evidence determines the **result**.

Examples the planner must keep:

- Ecommerce type does **not** run payment tests without OBSERVED payment integration, a sandbox/safe plan, and authorization
- Corporate type **does** keep authentication / portal modules when a login form or dashboard is OBSERVED

## Plan decisions (not results)

| Decision | Meaning |
| --- | --- |
| SELECTED | Planned. Not executed. Not PASS |
| NOT_APPLICABLE | Evidence says the module does not apply |
| NOT_TESTED | Applicable or relevant, but not run (no runner, uncertain evidence) |
| BLOCKED | Safety or failed prerequisite (authorize-heavy, payments) |
| REQUIRES_CONFIGURATION | Missing URL, API host, credentials, or documented workflows |

## Orchestrator hook

`resolveStagePlanSkip()` in `orchestrator-bridge.ts`:

- Missing plan → run (command stays compatible)
- One SELECTED module on a shared `stageKey` → one spawn (no duplicate run)
- Every mapped module unselected → `BLOCKED` or `NOT_EXECUTED` with a reason
- Never plan-skip: preflight, dependencies, discovery, inventory, intelligence, coverage-planning, collect, coverage, analyze, retest, allure, playwright-reports, report

## Master report

Section **8. WEBSITE CLASSIFICATION & QA STRATEGY** is inserted after Coverage and before Functional UI / E2E. Fifteen subsections. Planned modules are listed separately from executed modules.

## Notes folder

Human notebook (not runtime): `website intelligence engine/`.
