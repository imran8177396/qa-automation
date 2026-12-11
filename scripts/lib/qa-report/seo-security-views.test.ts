import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  aggregateStatus,
  buildSecurityViews,
  buildSeoViews,
  isPageSpecificControl,
  isSeoDefect,
  type SecurityControl,
  type SecurityFinding,
  type SeoRow,
} from './seo-security-views';

test('aggregate status: same everywhere shows once, mixed shows both counts, N/A rows are ignored', () => {
  assert.deepEqual(aggregateStatus(['FAIL', 'FAIL', 'FAIL']), { status: 'FAIL', pages: 3 });
  assert.deepEqual(aggregateStatus(['NOT_AVAILABLE', 'FAIL', 'FAIL']), { status: 'FAIL', pages: 2 });
  const mixed = aggregateStatus(['FAIL', 'FAIL', 'PASS']);
  assert.match(mixed.status, /^varies — FAIL 2 \/ PASS 1 \(see per-page detail\)$/);
  assert.equal(aggregateStatus(['NOT_AVAILABLE']).status, 'NOT_AVAILABLE');
});

test('security matrix is one row per site-wide control; page-specific controls stay per page', () => {
  const pages = ['/a', '/b', '/c'];
  const checklist: SecurityControl[] = pages.flatMap((page) => [
    { page, control: 'CSP', status: 'FAIL', observed: 'absent' },
    { page, control: 'HSTS', status: page === '/c' ? 'PASS' : 'FAIL', observed: page === '/c' ? 'max-age=1' : 'absent' },
    { page, control: 'Cookie Secure/HttpOnly/SameSite', status: 'NOT_TESTED', observed: 'no cookies observed' },
    { page, control: 'Directory listing', status: 'NOT_AVAILABLE', observed: 'NOT_AVAILABLE' },
  ]);
  const findings: SecurityFinding[] = pages.flatMap((page) => [
    { page, rule: 'content-security-policy', severity: 'medium', status: 'FAIL', expected: 'e', actual: 'absent' },
    { page, rule: 'cookie-attributes', severity: 'info', status: 'NOT_TESTED', expected: 'e', actual: 'none' },
  ]);
  const views = buildSecurityViews(checklist, findings);
  assert.deepEqual(views.matrix.map((r) => r.control), ['CSP', 'HSTS']);
  assert.equal(views.matrix[0]?.status, 'FAIL');
  assert.match(views.matrix[1]?.status ?? '', /^varies — FAIL 2 \/ PASS 1/);
  assert.equal(views.perPageControls.length, 6);
  assert.deepEqual(views.rules.map((r) => [r.rule, r.severity, r.pages]), [['content-security-policy', 'medium', 3]]);
  assert.equal(views.perPageFindings.length, 3);
  assert.equal(isPageSpecificControl('Exposed source maps/build artifacts'), true);
});

const seo = (rule: string, severity: string, page: string, detail = 'd'): SeoRow => ({ rule, severity, page, detail });

test('SEO: missing canonical/OG/JSON-LD and non-info severities are defects; the rest is inventory', () => {
  assert.equal(isSeoDefect(seo('missing-canonical', 'info', '/')), true);
  assert.equal(isSeoDefect(seo('missing-h1', 'low', '/')), true);
  assert.equal(isSeoDefect(seo('title', 'info', '/')), false);
});

test('SEO views group defects by rule, keep severity, and count coverage per rule', () => {
  const rows = [
    seo('title', 'info', '/a', 'X'),
    seo('title', 'info', '/b', 'X'),
    seo('missing-canonical', 'info', '/a', 'No canonical link.'),
    seo('missing-canonical', 'info', '/b', 'No canonical link.'),
    seo('missing-h1', 'low', '/a', 'no h1'),
  ];
  const views = buildSeoViews(rows);
  assert.equal(views.defects.length, 2);
  assert.equal(views.defects[0]?.severity, 'low');
  assert.deepEqual(views.defects.find((d) => d.rule === 'missing-canonical')?.pages, ['/a', '/b']);
  assert.equal(views.inventory.length, 2);
  const title = views.coverage.find((c) => c.rule === 'title');
  assert.deepEqual([title?.pagesChecked, title?.withFinding, title?.ok], [2, 0, 2]);
  const canonical = views.coverage.find((c) => c.rule === 'missing-canonical');
  assert.deepEqual([canonical?.pagesChecked, canonical?.withFinding, canonical?.ok], [2, 2, 0]);
});
