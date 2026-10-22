# Glossary

Short meanings used in these notes. If a word is not here, it is not a special term in this folder.

| Term | Meaning in this project |
| --- | --- |
| Website Intelligence Engine | Reads discovery artifacts, classifies pages, and plans existing-suite strategy. Code: `scripts/intelligence/`. Command: `npm run intelligence`. A PASS here is not a website pass. |
| Discovery | A crawl of a given URL that records pages and metadata. Command: `npm run discover -- <url>` |
| Inventory | A list of testable items found on discovered pages (buttons, links, fields, forms) |
| Page map | A structured list of discovered pages and routes (`discovery/page-map.json`) |
| Seed URL | The starting URL you pass to discovery |
| Scope | Which hosts and paths the crawl is allowed to follow. Same origin is the default |
| Safety policy | Hard rule: generated checks do not submit forms or click destructive controls |
| Decision rule | Classification = relevant; capabilities = applicable; prerequisites = can run; safety = permitted; evidence = result |
| BLOCKED | The check could not run, and the reason is recorded |
| NOT_TESTED | The item was seen but was not executed |
| REQUIRES_CONFIGURATION | Something needed (URL, credentials, documented API) was missing |
| `qa.config.json` | Project config for URLs, API requests, pipeline, and optional discovery or safety settings |
| `reports/` | The only source of truth for what a run actually found |
| Technical SEO | Observable page signals (title, canonical, robots, sitemap). Not a Google ranking score |
| Content QA | Structural checks (empty sections, placeholders, broken same-origin images). Not fact-checking marketing copy |
