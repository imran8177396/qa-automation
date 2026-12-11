import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { UiElementRecord } from '../discovery/ui-scan';
import { buildElementSignatures, dedupeSharedDestinations, dedupeSharedElementChecks } from './shared-element-dedupe';
import type { PlannedCheck } from './types';

const element = (partial: Partial<UiElementRecord>): UiElementRecord =>
  ({
    page: 'p',
    elementId: 'E1',
    elementType: 'input',
    locator: '#email',
    locatorCandidates: [],
    accessibleName: 'Email',
    visible: true,
    enabled: true,
    required: false,
    interactive: true,
    ...partial,
  }) as UiElementRecord;

const check = (partial: Partial<PlannedCheck>): PlannedCheck =>
  ({ id: 'C1', kind: 'visibility', title: 'Email — visible', targetUrl: 'https://x/a', targetElementId: 'E1', status: 'PLANNED', action: 'observe', ...partial }) as PlannedCheck;

test('the same control on two pages is checked once; the repeat is NOT_TESTED and names the covering check', () => {
  const signatures = buildElementSignatures([element({ elementId: 'E1' }), element({ elementId: 'E2', page: 'q' })]);
  const { checks, deduped } = dedupeSharedElementChecks(
    [check({ id: 'C1' }), check({ id: 'C2', targetElementId: 'E2', targetUrl: 'https://x/b' })],
    signatures
  );
  assert.equal(deduped, 1);
  assert.equal(checks[0]?.status, 'PLANNED');
  assert.equal(checks[1]?.status, 'NOT_TESTED');
  assert.equal(checks[1]?.action, 'none');
  assert.match(checks[1]?.reason ?? '', /^NOT_TESTED: shared element — covered by C1 on https:\/\/x\/a.*not a pass/);
});

test('controls that differ in locator or constraints are not merged', () => {
  const signatures = buildElementSignatures([
    element({ elementId: 'E1', maxLength: '10' }),
    element({ elementId: 'E2', maxLength: '50' }),
    element({ elementId: 'E3', locator: '#phone' }),
  ]);
  const { checks, deduped } = dedupeSharedElementChecks(
    [check({ id: 'C1' }), check({ id: 'C2', targetElementId: 'E2' }), check({ id: 'C3', targetElementId: 'E3' })],
    signatures
  );
  assert.equal(deduped, 0);
  assert.deepEqual(checks.map((c) => c.status), ['PLANNED', 'PLANNED', 'PLANNED']);
});

test('different kinds or cases on the same control each still run once', () => {
  const signatures = buildElementSignatures([element({ elementId: 'E1' }), element({ elementId: 'E2' })]);
  const { checks, deduped } = dedupeSharedElementChecks(
    [
      check({ id: 'C1', kind: 'visibility', title: 'Email — visible' }),
      check({ id: 'C2', kind: 'empty-input', title: 'Email — edge-empty' }),
      check({ id: 'C3', kind: 'visibility', title: 'Email — visible', targetElementId: 'E2' }),
    ],
    signatures
  );
  assert.equal(deduped, 1);
  assert.deepEqual(checks.map((c) => c.status), ['PLANNED', 'PLANNED', 'NOT_TESTED']);
});

test('checks that are not PLANNED, or have no recorded element, are left exactly as they are', () => {
  const signatures = buildElementSignatures([element({ elementId: 'E1' })]);
  const rows = [
    check({ id: 'C1' }),
    check({ id: 'C2', status: 'BLOCKED', reason: 'BLOCKED: x' }),
    check({ id: 'C3', targetElementId: undefined, kind: 'page-sanity' }),
    check({ id: 'C4', targetElementId: 'UNKNOWN' }),
  ];
  const { checks, deduped } = dedupeSharedElementChecks(rows, signatures);
  assert.equal(deduped, 0);
  assert.deepEqual(checks, rows);
});

test('an element with no locator has no signature, so its checks are never merged', () => {
  const signatures = buildElementSignatures([element({ elementId: 'E1', locator: null })]);
  assert.equal(signatures.size, 0);
});

test('several links to one destination request it once; the repeat names the covering check', () => {
  const nav = (id: string, href: string, kind = 'navigation') =>
    check({ id, kind: kind as PlannedCheck['kind'], targetElementId: undefined, expect: { href } as PlannedCheck['expect'] });
  const { checks, deduped } = dedupeSharedDestinations([
    nav('N1', 'https://x/a/b'),
    nav('N2', 'https://x/a/b'),
    nav('N3', 'https://x/a/c'),
    nav('B1', 'https://x/a/b', 'broken-link'),
    check({ id: 'V1', kind: 'link-href', expect: { href: 'https://x/a/b' } as PlannedCheck['expect'] }),
    check({ id: 'V2', kind: 'link-href', expect: { href: 'https://x/a/b' } as PlannedCheck['expect'] }),
  ]);
  assert.equal(deduped, 1);
  assert.equal(checks.find((c) => c.id === 'N2')?.status, 'NOT_TESTED');
  assert.match(checks.find((c) => c.id === 'N2')?.reason ?? '', /already checked by N1/);
  for (const id of ['N1', 'N3', 'B1', 'V1', 'V2']) assert.equal(checks.find((c) => c.id === id)?.status, 'PLANNED', id);
});
