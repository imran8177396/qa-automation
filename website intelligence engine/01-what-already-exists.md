# Discovery vs Website Intelligence

Discovery **learns** the website. Intelligence **reads** what discovery already wrote and plans how to test it.

## Discovery (already existed)

```bash
npm run discover -- <url>
```

Crawls a given URL (bounded, same origin by default), optionally logs in when credentials are supplied, and writes:

| File | What it is |
| --- | --- |
| `reports/discovery/discovery.json` | Raw crawl |
| `discovery/page-map.json` | Pages, routes, titles, status |
| `discovery/ui-inventory.json` | Buttons, links, fields |

Generated checks still never submit forms or click destructive controls.

## Intelligence (added)

```bash
npm run intelligence
```

Reads those files. If they are missing, the engine records **REQUIRES_CONFIGURATION** and stops. It never invents a page list.

| Stage | Module | Output |
| --- | --- | --- |
| 1. Audit | `scripts/intelligence/audit.ts` | Completeness, counts, gaps |
| 2. Classification | `scripts/intelligence/classify.ts` | Page kind + evidence |
| 3. Strategy | `scripts/intelligence/strategy.ts` | Existing-suite plan |
| 4. Orchestrator | `scripts/run-intelligence.ts` + `qa:all` stage `intelligence` | `reports/intelligence/` |

## Page kinds (evidence only)

| Kind | When it is used |
| --- | --- |
| `autoindex` | Discovery marked the page as a directory listing |
| `error` | Access is error, a crawl error was recorded, or HTTP status ≥ 400 |
| `gated` | Access is gated |
| `login` | Auth discovery recorded a login page/form or a password field was observed. A `/login` URL alone is **not** enough |
| `form` | A form count or form-like field was observed |
| `home` | Route is `/` or the URL is the discovery seed |
| `listing` | List / table / card elements were observed |
| `content` | A title or heading was observed |
| `unknown` | No stronger signal |

## Strategy rules (short)

- **Gated page** → every suite is BLOCKED (credentials are not invented)
- **Autoindex** → SEO/content NOT_APPLICABLE (same skip the existing engines already use)
- **Error / failed load** → UI status is planned; other suites stay NOT_TESTED
- **Destructive element** → NOT_TESTED (safety policy)
- **Unknown kind** → UI presence only; other suites are not inferred

Strategy rows name existing commands such as `npm run test:ui`. Intelligence does not run those commands.
