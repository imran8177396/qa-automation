# Whole pipeline (`qa:all`)

The **single flowchart document** with the numbered child stages and intelligence together is [03-flowcharts.md](03-flowcharts.md). This file is extra detail.

Source: `scripts/run-all.ts`, `scripts/orchestrator/stages.ts`, `scripts/orchestrator/phases.ts`, `scripts/orchestrator/contract-flow.ts`, `scripts/orchestrator/universal-qa-flow.ts`.

Nothing here invents a stage that is not in those files.

## Single command

```bash
npm run qa:all -- --url "https://example.com"
```

That command:

1. Resolves the URL (`--url`, env, last target, or `qa.config.json`)
2. Cleans previous-run artifacts (unless `--keep-artifacts`)
3. Runs child stages in order
4. Writes coverage, failure analysis, retest, and reports
5. Writes `MASTER-QA-REPORT` into the PKT history folder

Intelligence PASS is not a website PASS.

## 11 orchestrator phases

These names are from `ORCHESTRATOR_PHASE_NAMES` in `scripts/orchestrator/phases.ts`.

| # | Phase | What runs |
| --- | --- | --- |
| 1 | DISCOVER | preflight, dependencies, discovery |
| 2 | INVENTORY | inventory |
| 3 | PLAN | intelligence, coverage-planning |
| 4 | SELECT ENABLED TEST ENGINES | recorded selection (pipeline defaults + `tests.*.enabled`) |
| 5 | EXECUTE | e2e, visual, responsive, cross-browser, accessibility, api, performance, security, seo, content, workflows, plus enabled opt-ins |
| 6 | NORMALIZE RESULTS | collect (in-process, no extra child script) |
| 7 | ASSERTIONS | quality-gate evaluation from collected results |
| 8 | COVERAGE | coverage |
| 9 | FAILURE ANALYSIS | analyze |
| 10 | RETEST | retest (`--automation-only`) |
| 11 | REPORT | allure, playwright-reports, report |

## 20 named contract steps

From `CONTRACT_NAMED_STEPS` in `scripts/orchestrator/contract-flow.ts`. Extra stages still run **between** these keys. They are not a 21st contract step.

| n | Stage key | Title |
| --- | --- | --- |
| 1 | preflight | Preflight |
| 2 | discovery | Discovery |
| 3 | inventory | Inventory |
| 4 | coverage-planning | Coverage planning |
| 5 | e2e | Playwright UI/E2E |
| 6 | visual | Visual |
| 7 | responsive | Responsive |
| 8 | cross-browser | Cross-browser |
| 9 | accessibility | Accessibility |
| 10 | api | Postman API |
| 11 | performance | UI performance |
| 12 | performance | JMeter smoke (same child as 11) |
| 13 | security | Security |
| 14 | seo | SEO/content |
| 15 | coverage | Coverage |
| 16 | analyze | Failure analysis |
| 17 | retest | Retest where appropriate |
| 18 | allure | Allure |
| 19 | playwright-reports | Playwright reports |
| 20 | report | Final QA summary |

Contract steps 11 and 12 share **one** process: `scripts/run-performance.ts` (liveness only, never `--authorize-heavy` by default).

## Extra stages that still run

Not in the 20-name list. They are real `buildStages()` children.

| Stage key | Script | Phase |
| --- | --- | --- |
| dependencies | `scripts/run-dependencies.ts` | DISCOVER |
| intelligence | `scripts/run-intelligence.ts` | PLAN |
| content | `scripts/run-content.ts` | EXECUTE |
| workflows | `scripts/run-workflows.ts` | EXECUTE |
| collect | in-process (`script: null`) | NORMALIZE RESULTS |

## Default execute engines

Always selected as pipeline defaults (`PIPELINE_EXECUTE_STAGE_KEYS`):

e2e, visual, responsive, cross-browser, accessibility, api, performance, security, seo, content, workflows

After intelligence writes `reports/intelligence/execution-plan.json`, execute-stage `skip()` consults that plan. Unselected stages are recorded `BLOCKED` / `NOT_EXECUTED` with a reason. They are not silent skips.

Safety, coverage, and reporting stages are never plan-skipped.

## Opt-in engines

Included in EXECUTE only when `qa.config.json` `tests.<id>.enabled` is true. Default is false unless config says otherwise.

integration, contract, database, smoke, sanity, regression, reliability, resilience, deployment, localization, ai, productionVerification, effectiveness

`tests.effectiveness` (OWASP-style mutation lab via Stryker) stays **off** unless `enabled` is true. It is not part of the default 27-stage run.

## 31 conceptual Universal QA steps

From `UNIVERSAL_QA_STEPS`. These map onto existing children. The orchestrator does **not** spawn 31 processes.

1. Read configuration  
2. Validate environment  
3. Discover application  
4. Build page map  
5. Build UI inventory  
6. Build workflow inventory  
7. Build API inventory  
8. Determine applicable tests  
9. Build test inventory  
10. Build coverage plan  
11. Generate/update required automation  
12. Execute tests  
13. Collect screenshots  
14. Collect videos  
15. Collect traces  
16. Collect logs  
17. Collect network/console evidence where available  
18. Execute API tests  
19. Execute performance tests according to safety policy  
20. Execute security checks  
21. Execute SEO/content checks  
22. Calculate coverage  
23. Analyze failures  
24. Retest appropriate failures  
25. Generate Allure  
26. Generate Playwright report  
27. Generate Postman report  
28. Generate JMeter report  
29. Generate final QA summary  
30. Determine quality gate  
31. Return final PASS/FAIL/BLOCKED result  

## Discovery lifecycle (inside the discovery child)

PUBLIC DISCOVERY → AUTH DETECTION → AUTHENTICATION (if required) → LOGIN VERIFICATION → AUTHENTICATED DISCOVERY → MERGE INVENTORIES

Then CLASSIFY / PLAN / GENERATE / EXECUTE / ANALYZE / RETEST / COVERAGE / REPORT / QUALITY GATE.

Missing credentials must not block public-page testing.

## Capabilities added inside existing stages

These are not new `qa:all` stages. They run inside the stages already listed above.

| Capability | Where it runs | Default | Artifacts |
| --- | --- | --- | --- |
| Authentication | Discovery child: detect login, verify, authenticated crawl, merge | On when a login form is observed | `reports/discovery/authentication-orchestration.json` |
| Exploratory scenarios | Coverage planning writes them; e2e tag `@exploratory` executes evidence-backed rows | `exploration.enabled` true, bounded | `reports/discovery/exploratory-scenarios.json` |
| Failure recovery | After failure analysis; retest honors `retryAllowed` | On, one attempt | `reports/failures/recovery.json` |
| OWASP ZAP | End of security stage (`scripts/run-security.ts`) | **Off** until `security.zap.enabled` and `authorized` | `reports/security/zap/` |
| Effectiveness lab | Opt-in execute engine `tests.effectiveness` | **Off** | `reports/quality/effectiveness.json` |
| Report PDF | After MASTER HTML in the report phase | On | `MASTER-QA-REPORT.pdf` beside the HTML |

Rules that stay in force:

- Exploratory rows are not official item coverage until executed, and a pass is still not a coverage claim.
- Recovery keeps the original **FAIL**. A later pass is `RECOVERED_AFTER_FAILURE`, not a first-attempt pass.
- ZAP baseline is passive. Active scan needs `activeScan` plus an allowlisted host. Scanner errors are not vulnerabilities.
- Report tables use full width and a smaller font. Text that does not fit wraps onto the next line. PDF tables longer than 40 rows are shortened; HTML and JSON keep every row.

## What the pipeline must not do

- Invent pages, APIs, credentials, or results
- Treat skipped / blocked / unknown as PASS
- Treat SELECTED (planned) as tested
- Run heavy JMeter or live payments without authorization
- Submit forms or click destructive controls in generated checks
- Claim Jenkins is a working controller (`jenkins/` is pipeline source only)
