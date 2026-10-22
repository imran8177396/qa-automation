import type { FindingRecord, FindingsCatalog } from './findings-catalog';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function evidenceLabel(finding: FindingRecord): string {
  return finding.evidence.map((item) => `${item.kind}: ${item.availability}`).join('; ');
}

export function renderFindingsSection(catalog: FindingsCatalog): string {
  const rows = catalog.findings
    .map((finding) => {
      const evidence = finding.evidence
        .map((item) => `<li>${escapeHtml(item.kind)} — ${escapeHtml(item.availability)}${item.path ? ` (${escapeHtml(item.path)})` : ''}</li>`)
        .join('');
      return `<article class="finding" id="${escapeHtml(finding.findingId)}" data-module="${escapeHtml(finding.module)}" data-severity="${escapeHtml(finding.severity)}" data-status="${escapeHtml(finding.status)}" data-browser="${escapeHtml(finding.browser ?? '')}" data-viewport="${escapeHtml(finding.viewport ?? '')}" data-url="${escapeHtml(finding.url)}">
        <h3><a href="#${escapeHtml(finding.findingId)}">${escapeHtml(finding.findingId)}</a> ${escapeHtml(finding.status)}</h3>
        <p>${escapeHtml(finding.module)} · ${escapeHtml(finding.url)} · ${escapeHtml(finding.page)}</p>
        <p>Test case ${escapeHtml(finding.testCaseId)} · Attempt ${escapeHtml(finding.attemptId)}</p>
        <p>Expected ${escapeHtml(finding.expected)} · Actual ${escapeHtml(finding.actual)}</p>
        <p>Evidence ${escapeHtml(evidenceLabel(finding))}</p>
        <details>
          <summary>Evidence and reproduction</summary>
          <p>${escapeHtml(finding.reproductionSteps)}</p>
          <ul>${evidence}</ul>
        </details>
      </article>`;
    })
    .join('');
  return `<section id="findings" class="report-section">
    <h2>Findings</h2>
    <p>${escapeHtml(catalog.reason)} Unique failed test cases: ${catalog.summary.uniqueFailedTestCases}. Assertion failures: ${catalog.summary.assertionFailureCount}. Finding rows: ${catalog.summary.findingCount}.</p>
    <label>Search <input id="finding-search" type="search" /></label>
    <label>Module <input id="finding-module" type="search" /></label>
    <label>Severity <input id="finding-severity" type="search" /></label>
    <label>Status <input id="finding-status" type="search" /></label>
    <label>Browser <input id="finding-browser" type="search" /></label>
    <label>Viewport <input id="finding-viewport" type="search" /></label>
    <label>URL <input id="finding-url" type="search" /></label>
    <div id="finding-list">${rows || '<p>No non-passing canonical attempts were recorded.</p>'}</div>
    <script>
      const fields = ['module','severity','status','browser','viewport','url'];
      function applyFindingFilters() {
        const query = (document.getElementById('finding-search').value || '').toLowerCase();
        document.querySelectorAll('#finding-list .finding').forEach((node) => {
          const text = node.textContent.toLowerCase();
          const matchesQuery = !query || text.includes(query);
          const matchesFields = fields.every((field) => {
            const value = (document.getElementById('finding-' + field).value || '').toLowerCase();
            return !value || (node.dataset[field] || '').toLowerCase().includes(value);
          });
          node.hidden = !(matchesQuery && matchesFields);
        });
      }
      ['finding-search', ...fields.map((field) => 'finding-' + field)].forEach((id) => {
        const node = document.getElementById(id);
        if (node) node.addEventListener('input', applyFindingFilters);
      });
    </script>
  </section>`;
}
