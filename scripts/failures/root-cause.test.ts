import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  groupByRootCause,
  memberFromFinding,
  membersFromFailure,
  normalizeMessage,
  type RootCauseFailureInput,
} from './root-cause';

function axeFailure(id: string, page: string, browser: string): RootCauseFailureInput {
  return {
    id,
    testId: `axe.spec.ts::axe scan ${page}::${browser}`,
    title: `axe scan ${page}`,
    source: 'accessibility',
    evidence: {
      specFile: 'axe.spec.ts',
      projectName: browser,
      errorMessage: [
        `Error: axe violations on ${page} (2):`,
        '- link-name (serious): Links must have discernible text — .fixed, .gap-1',
        '- landmark-unique (moderate): Landmarks should have a unique role — .bg-white\\/90',
      ].join('\n'),
    },
  };
}

describe('root-cause grouping', () => {
  it('one axe rule on one selector across 20 pages and 3 browsers is one defect affecting 20 pages', () => {
    const rows: RootCauseFailureInput[] = [];
    for (let i = 0; i < 20; i += 1) {
      for (const browser of ['chromium', 'firefox', 'webkit']) {
        rows.push(axeFailure(`A11Y-${i}-${browser}`, `/page-${i}/`, browser));
      }
    }
    const groups = groupByRootCause(rows.flatMap((row) => membersFromFailure(row, 'Accessibility')));
    assert.equal(groups.length, 2, 'two rules → two defects, not 60 rows');
    const linkName = groups.find((group) => group.signature === 'rule:axe:link-name|sel:.fixed');
    assert.ok(linkName);
    assert.equal(linkName.pages.length, 20);
    assert.deepEqual(linkName.browsers, ['chromium', 'firefox', 'webkit']);
    assert.equal(linkName.rawIds.length, 60);
  });

  it('merges an axe failure row with the matching findings.json row for the same rule and selector', () => {
    const fromFailure = membersFromFailure(axeFailure('A11Y-1', '/', 'chromium'), 'Accessibility');
    const fromFinding = memberFromFinding(
      { rule: 'axe:link-name', selector: '.fixed', pagePath: '/About/', impact: 'serious', actual: 'Links must have discernible text (5 node(s))' },
      'Accessibility'
    );
    const groups = groupByRootCause([...fromFailure, fromFinding]);
    const linkName = groups.find((group) => group.signature === 'rule:axe:link-name|sel:.fixed');
    assert.ok(linkName);
    assert.deepEqual(linkName.pages, ['/', '/About/']);
    assert.deepEqual(linkName.rawIds, ['A11Y-1', 'axe:link-name@/About/']);
  });

  it('identical error messages on different pages are one defect; different messages stay separate', () => {
    const row = (id: string, path: string, message: string): RootCauseFailureInput => ({
      id,
      testId: `pages.spec.ts::${path} layout::chromium`,
      title: `${path} layout`,
      source: 'visual',
      evidence: { specFile: 'pages.spec.ts', projectName: 'chromium', errorMessage: message },
    });
    const groups = groupByRootCause(
      [
        row('V-1', '/', "Error: A snapshot doesn't exist at D:\\repo\\baselines\\home-full.png."),
        row('V-2', '/About/', "Error: A snapshot doesn't exist at D:\\repo\\baselines\\about-full.png."),
        row('V-3', '/Contact/', 'Error: Screenshot comparison failed: 1200 pixels differ'),
      ].flatMap((failure) => membersFromFailure(failure, 'Visual'))
    );
    assert.equal(groups.length, 2);
    assert.deepEqual(groups[0]!.rawIds, ['V-1', 'V-2']);
    assert.deepEqual(groups[1]!.rawIds, ['V-3']);
  });

  it('the same message from different specs is not merged', () => {
    const timeout = (id: string, spec: string): RootCauseFailureInput => ({
      id,
      source: 'e2e',
      evidence: { specFile: spec, errorMessage: 'TimeoutError: page.goto: Timeout 35000ms exceeded.' },
    });
    const groups = groupByRootCause(
      [timeout('T-1', 'home.spec.ts'), timeout('T-2', 'contact.spec.ts')].flatMap((row) => membersFromFailure(row, 'Functional'))
    );
    assert.equal(groups.length, 2);
  });

  it('merges a stage finding collected as a failure with the same module finding', () => {
    const failure = membersFromFailure(
      {
        id: 'SECURITY-0001',
        testId: 'security::content-security-policy::https://example.test/About/',
        title: 'content-security-policy',
        source: 'security',
        evidence: {
          specFile: 'reports/security/summary.json',
          errorMessage: 'content-security-policy missing on https://example.test/About/\nExpected: content-security-policy\nActual: absent',
        },
      },
      'Security'
    );
    const finding = memberFromFinding(
      { rule: 'content-security-policy', page: 'https://example.test/', actual: 'absent' },
      'Security'
    );
    const groups = groupByRootCause([...failure, finding]);
    assert.equal(groups.length, 1);
    assert.deepEqual(groups[0]!.pages, ['/About/', '/']);
  });

  it('splits a responsive page test into one member per failed check, grouped by check + symptom across pages', () => {
    const overflow = (page: string, path: string, px: number) =>
      [
        'Error: Responsive check: has no horizontal overflow',
        `Page: ${page} (${path})`,
        'Viewport: mobile (390x844)',
        'Affected element: document',
        'Expected: scrollWidth <= viewport width',
        `Actual: scrollWidth ${px}px > 390px`,
        'Engine: emulated viewport',
        '',
        'expect(received).toBeTruthy()',
        '',
        'Received: false',
      ].join('\n');
    const navTimeout = [
      'Error: Responsive check: in-scope navigation works',
      'locator.click: Timeout 20000ms exceeded.',
      'Call log:',
      '  - waiting for getByRole(\'link\', { name: \'Home\' })',
    ].join('\n');
    const row = (id: string, page: string, path: string, px: number): RootCauseFailureInput => ({
      id,
      testId: `responsive.spec.ts::${page} responsive checks::mobile-webkit`,
      title: `${page} responsive checks`,
      source: 'responsive',
      evidence: {
        specFile: 'tests/e2e/responsive/responsive.spec.ts',
        projectName: 'mobile-webkit',
        errorMessage: [overflow(page, path, px), overflow(page, path, px), navTimeout].join('\n'),
      },
    });
    const home = membersFromFailure(row('RSP-1', 'home', '/', 412), 'Responsive');
    assert.deepEqual(
      home.map((member) => member.signature),
      [
        'spec:tests/e2e/responsive/responsive.spec.ts|check:has no horizontal overflow|msg:document — scrollWidth #px > #px',
        'spec:tests/e2e/responsive/responsive.spec.ts|check:in-scope navigation works|msg:locator.click: Timeout #ms exceeded.',
      ],
      'one member per failed check; the repeated first error is not counted twice'
    );
    assert.equal(home[0]!.page, '/');
    assert.equal(home[0]!.label, 'has no horizontal overflow: document — scrollWidth 412px > 390px');

    const groups = groupByRootCause([
      ...home,
      ...membersFromFailure(row('RSP-2', 'About-OurTeam', '/About/OurTeam/', 455), 'Responsive'),
    ]);
    assert.equal(groups.length, 2, 'same check + symptom on two pages is one defect');
    const overflowGroup = groups.find((group) => group.signature.includes('check:has no horizontal overflow'));
    assert.deepEqual(overflowGroup?.pages, ['/', '/About/OurTeam/']);
    assert.deepEqual(overflowGroup?.rawIds, ['RSP-1', 'RSP-2']);
  });

  it('never drops a row: every member lands in exactly one group', () => {
    const members = [
      ...membersFromFailure(axeFailure('A-1', '/', 'chromium'), 'Accessibility'),
      ...membersFromFailure(axeFailure('A-2', '/x/', 'firefox'), 'Accessibility'),
      memberFromFinding({ id: 'SEC-1', detail: 'CSP absent', severity: 'medium' }, 'Security'),
    ];
    const groups = groupByRootCause(members);
    assert.equal(
      groups.reduce((sum, group) => sum + group.members.length, 0),
      members.length
    );
  });

  it('normalizes URLs, paths, page paths, and numbers only', () => {
    assert.equal(
      normalizeMessage('Error: /contactUs/ [non-footer #0] href="https://wa.me/923213112222": rel must include noopener'),
      normalizeMessage('Error: / [non-footer #0] href="https://wa.me/1": rel must include noopener')
    );
    assert.notEqual(normalizeMessage('rel must include noopener'), normalizeMessage('rel must include noreferrer'));
  });
});
