# Website Intelligence Engine — Notes

**Start here.** This folder explains the Website Intelligence Engine in plain language.

The engine **code** lives under `scripts/intelligence/`. This folder is the human-readable notebook.

## What the engine does

After discovery writes page and UI inventories, intelligence:

1. **Audits** those files (what exists, what is missing, what is gated or truncated)
2. **Classifies** each discovered page from observed evidence (home, login, form, and so on)
3. **Plans strategy** — which existing npm suites apply, and which rows stay BLOCKED / NOT_TESTED
4. **Runs in the orchestrator** as the `intelligence` stage, after inventory and before coverage planning

It does **not** crawl the website again. It does **not** execute UI, SEO, or other suites. It does **not** claim the website passed.

## How to read this folder

| File | Read it when you want to… |
| --- | --- |
| [README.md](README.md) | Get oriented (this page) |
| [01-what-already-exists.md](01-what-already-exists.md) | Learn discovery vs intelligence |
| [02-notes-to-add.md](02-notes-to-add.md) | See what was implemented and add new ideas |
| [03-glossary.md](03-glossary.md) | Look up a term |

## Commands

```bash
npm run qa:all -- --url "https://example.com"
```

That single command is the workflow. It determines the website type, explains the classification, selects applicable modules, executes only permitted tests in order, and reports what was not tested and why.

Do not treat intelligence PASS as a website PASS. SELECTED means planned.

Steps 1–5 of this engine (audit, classify, plan, orchestrator, report) were implemented and verified one at a time. Do not collapse them into one unprompted rewrite.

Optional pieces:

```bash
npm run discover -- <url>
npm run intelligence
```

`qa.config.json` → `intelligence.enabled` (default true). Set it false to record NOT_TESTED instead of inventing a result.

## Where the report lands

| File | What it is |
| --- | --- |
| `reports/intelligence/intelligence.md` | Human-readable report — start here |
| `reports/intelligence/summary.json` | Full engine result |
| `reports/intelligence/audit.json` | Stage 1 |
| `reports/intelligence/classification.json` | Stage 2 |
| `reports/intelligence/strategy.json` | Stage 3 |

A `PASS` on this engine means the audit and plan were written honestly. It is **not** a website pass.
