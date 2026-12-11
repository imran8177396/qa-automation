# Notes — implemented and still open

Each **note card** is one idea. Implemented cards stay here so the history is visible.

If you do not know a field, write **Not decided yet**. Do not invent a website, API, credential, or expected result.

---

## Note card (copy this)

```md
### Short title

| Field | Write here |
| --- | --- |
| Date added | YYYY-MM-DD |
| Added by | Name |
| Status | Idea / Ready to implement / Blocked / Added to the engine |
| Why it matters | One or two sentences a new teammate can understand |
| What the engine should do | Plain behavior, not code |
| What it must not do | Guardrails |
| Evidence we would trust | Which file or report would prove it works |
| Open questions | Write "None" or list them |
| Depends on | Existing discovery? New config? Credentials? |

**Details**

Write the full note here in short paragraphs.
```

---

## Ideas not yet in the engine

_No new ideas are waiting. Add the next card below this line._

---

## Blocked

_Nothing is blocked._

---

## Added to the engine

### Audit discovery artifacts

| Field | Write here |
| --- | --- |
| Date added | 2026-10-09 |
| Added by | Implementation |
| Status | Added to the engine |
| Why it matters | Anyone can see what discovery actually found before tests run |
| What the engine should do | Count pages, routes, elements, forms, links, gated/error pages; list missing artifacts and truncated crawls |
| What it must not do | Invent pages or treat a missing crawl as an empty successful site |
| Evidence we would trust | `reports/intelligence/audit.json` and `intelligence.md` |
| Open questions | None |
| Depends on | `npm run discover` artifacts |

### Classify pages from evidence

| Field | Write here |
| --- | --- |
| Date added | 2026-10-09 |
| Added by | Implementation |
| Status | Added to the engine |
| Why it matters | Later suites need an honest page kind, not a guess from the URL path |
| What the engine should do | Label home / login / form / content / listing / error / gated / autoindex / unknown using observed signals |
| What it must not do | Call a page “login” only because the path is `/login` |
| Evidence we would trust | `reports/intelligence/classification.json` |
| Open questions | None |
| Depends on | Audit + page map / UI inventory / auth discovery |

### Plan existing-suite strategy

| Field | Write here |
| --- | --- |
| Date added | 2026-10-09 |
| Added by | Implementation |
| Status | Added to the engine |
| Why it matters | Teams need a readable plan of which current npm suites apply |
| What the engine should do | Emit PLANNED / BLOCKED / NOT_TESTED / NOT_APPLICABLE rows for ui, visual, responsive, accessibility, seo, content, security |
| What it must not do | Execute those suites, invent an API suite, or authorize destructive clicks |
| Evidence we would trust | `reports/intelligence/strategy.json` |
| Open questions | None |
| Depends on | Classification |

### Orchestrator integration

| Field | Write here |
| --- | --- |
| Date added | 2026-10-09 |
| Added by | Implementation |
| Status | Added to the engine |
| Why it matters | Intelligence has to run in the same pipeline as discovery, not as a side script someone might forget |
| What the engine should do | Run as `qa:all` stage `intelligence` after inventory and before coverage planning; also run inside `npm run qa:test` |
| What it must not do | Become a 21st named contract step or a second crawler |
| Evidence we would trust | Stage key `intelligence` in `scripts/orchestrator/stages.ts`; `npm run intelligence` |
| Open questions | None |
| Depends on | Discovery enabled; `intelligence.enabled` in `qa.config.json` |
