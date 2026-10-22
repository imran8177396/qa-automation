# Engine Structure

**Single flowchart document:** [03-flowcharts.md](03-flowcharts.md)  
**Word file:** [Engine-Structure.docx](Engine-Structure.docx)

That one document shows the **numbered child-stage pipeline** and the **Website Intelligence Engine** together.

| File | What it is |
| --- | --- |
| [03-flowcharts.md](03-flowcharts.md) | **Open this** — combined flowcharts + 27-stage table + intelligence |
| [Engine-Structure.docx](Engine-Structure.docx) | Same content as a Word document |
| [01-pipeline.md](01-pipeline.md) | Extra detail on phases and contract steps |
| [02-website-intelligence-engine.md](02-website-intelligence-engine.md) | Extra detail on intelligence files |

Live default `qa:all` with current `qa.config.json` is **27 stages**, not 26. Stage **5** is intelligence. Recent capabilities (authentication, exploration, recovery, optional ZAP, optional effectiveness lab, PDF) are documented in [01-pipeline.md](01-pipeline.md) and [03-flowcharts.md](03-flowcharts.md). They do not add another default stage.

```bash
npm run qa:all -- --url "https://example.com"
```
