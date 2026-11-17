import assert from 'node:assert/strict';
import { test } from 'node:test';
import { elementLocatorKey, generationInventoryToPageMapAndUi, type GenerationInventory, type LocatorLookup } from '../discovery/generation-contract';
import { classifyOwner } from '../failures/owner';
import type { FailureEvidence } from '../failures/types';
import { downgradeUnrunnableChecks, unrunnableReason } from './runnable-guard';
import type { PlannedCheck } from './types';

const check = (partial: Partial<PlannedCheck>): PlannedCheck =>
  ({ id: 'INV-1', kind: 'form-presence', title: 't', targetUrl: 'https://x/', status: 'PLANNED', ...partial }) as PlannedCheck;

test('a PLANNED check that needs a locator but has none is NOT_TESTED, with a reason that says it is not a product failure', () => {
  const { checks, downgraded } = downgradeUnrunnableChecks([check({ kind: 'required-state' })]);
  assert.equal(downgraded, 1);
  assert.equal(checks[0]?.status, 'NOT_TESTED');
  assert.match(checks[0]?.reason ?? '', /^NOT_TESTED: .*no stable locator.*not a product failure/);
});

test('checks that can run are left exactly as they are', () => {
  const runnable = [
    check({ kind: 'page-sanity' }),
    check({ kind: 'broken-link' }),
    check({ kind: 'form-presence', expect: { locator: '#email' } }),
    check({ kind: 'accessible-name', expect: { locator: '#a', accessibleName: 'Email' } }),
    check({ kind: 'security-observation', expect: { locator: '#pw', inputType: 'password' } }),
    check({ kind: 'form-presence', status: 'BLOCKED', reason: 'BLOCKED: x' }),
  ];
  const { checks, downgraded } = downgradeUnrunnableChecks(runnable);
  assert.equal(downgraded, 0);
  assert.deepEqual(checks, runnable);
});

test('accessible-name needs a recorded name, and a non-password security observation has no procedure', () => {
  assert.match(unrunnableReason(check({ kind: 'accessible-name', expect: { locator: '#a' } })) ?? '', /accessible name/);
  assert.match(unrunnableReason(check({ kind: 'security-observation', expect: { locator: '#a', inputType: 'text' } })) ?? '', /procedure/);
});

const inventory: GenerationInventory = {
  version: '1',
  screens: [
    {
      screenId: 'SCREEN-001',
      url: 'https://x/',
      elements: [
        { elementId: 'ELEMENT-001', type: 'text-input', screenId: 'SCREEN-001', label: 'Email', required: false, category: 'input' },
        { elementId: 'ELEMENT-002', type: 'text-input', screenId: 'SCREEN-001', label: 'Other', required: false, category: 'input' },
      ],
    },
  ],
} as unknown as GenerationInventory;

test('generated elements get the real locator from the UI inventory, and none when the crawl had none', () => {
  const locators: LocatorLookup = new Map([[elementLocatorKey('SCREEN-001', 'ELEMENT-001'), { locator: '#email', locatorCandidates: ['#email'] }]]);
  const { ui } = generationInventoryToPageMapAndUi(inventory, locators);
  assert.equal(ui.elements.find((e) => e.elementId === 'ELEMENT-001')?.locator, '#email');
  assert.equal(ui.elements.find((e) => e.elementId === 'ELEMENT-002')?.locator, null);
  // Without a lookup the contract behaves exactly as before.
  assert.equal(generationInventoryToPageMapAndUi(inventory).ui.elements[0]?.locator, null);
});

const evidence = (message: string): FailureEvidence =>
  ({ id: 'x', source: 'e2e', title: 't', testId: 't', errorMessage: message, stackTrace: 'n/a', durationMs: 1, retryCount: 0, attemptStatuses: ['failed'] }) as unknown as FailureEvidence;

test('a generated-spec "missing locator" error is AUTOMATION; a real page problem with similar words is not', () => {
  const gap = classifyOwner(evidence('Error: INV-9726-FORM-001-form-fields missing locator'), 'UNKNOWN');
  assert.equal(gap.ownerClassification, 'AUTOMATION');
  assert.equal(gap.ownerRuleFired, 'ERROR_TEXT_PLANNING_GAP');
  const fill = classifyOwner(evidence('Error: INV-1234-FORM-001-form-all-valid missing fill value'), 'UNKNOWN');
  assert.equal(fill.ownerClassification, 'AUTOMATION');
  const product = classifyOwner(evidence('Error: link-12 missing accessible name on the page'), 'ASSERTION_FAILURE');
  assert.notEqual(product.ownerRuleFired, 'ERROR_TEXT_PLANNING_GAP');
});

test('element ids restart on every screen: each screen gets its own locator, never another screen\'s', () => {
  const two = {
    version: '1',
    screens: [
      { screenId: 'SCREEN-001', url: 'https://x/', elements: [{ elementId: 'ELEMENT-001', type: 'link', screenId: 'SCREEN-001', label: 'Home link', category: 'link' }] },
      { screenId: 'SCREEN-002', url: 'https://x/a', elements: [{ elementId: 'ELEMENT-001', type: 'link', screenId: 'SCREEN-002', label: 'About link', category: 'link' }] },
    ],
  } as unknown as GenerationInventory;
  const locators: LocatorLookup = new Map([
    [elementLocatorKey('SCREEN-001', 'ELEMENT-001'), { locator: 'a#home', locatorCandidates: [] }],
    [elementLocatorKey('SCREEN-002', 'ELEMENT-001'), { locator: 'a#about', locatorCandidates: [] }],
  ]);
  const byPage = new Map(generationInventoryToPageMapAndUi(two, locators).ui.elements.map((e) => [e.page, e.locator]));
  assert.equal(byPage.get('https://x/'), 'a#home');
  assert.equal(byPage.get('https://x/a'), 'a#about');
});

test('link journeys: same-site destinations stay runnable; click-through, other sites and kinds without a procedure are NOT_TESTED', () => {
  const link = (kind: string, href: string) =>
    check({ kind: kind as PlannedCheck['kind'], targetUrl: 'https://www.x.co/', expect: { locator: 'a#l', href } as PlannedCheck['expect'] });
  assert.equal(unrunnableReason(link('navigation', 'https://www.x.co/a/b')), null);
  assert.equal(unrunnableReason(link('navigation', 'https://x.co/a/b')), null, 'apex and www are the same site');
  assert.equal(unrunnableReason(link('link-href', 'https://other.org/')), null, 'the href attribute is read on the page, no request is made');
  assert.match(unrunnableReason(link('navigation', 'https://other.org/a/b')) ?? '', /another site/);
  assert.match(unrunnableReason(link('broken-link', 'https://other.org/')) ?? '', /another site/);
  assert.match(unrunnableReason(link('click-link', 'https://www.x.co/a')) ?? '', /leaves the page under test/);
  assert.match(unrunnableReason(check({ kind: 'click-behavior' as PlannedCheck['kind'] })) ?? '', /no executable procedure/);
});

test('links carry the discovered href and attributes through the generation contract, keyed by screen', () => {
  const inv = {
    version: '1',
    screens: [{ screenId: 'SCREEN-001', url: 'https://x/', elements: [{ elementId: 'ELEMENT-001', type: 'link', screenId: 'SCREEN-001', label: 'Career', category: 'link' }] }],
  } as unknown as GenerationInventory;
  const locators: LocatorLookup = new Map([
    [elementLocatorKey('SCREEN-001', 'ELEMENT-001'), { locator: 'a#c', locatorCandidates: [], href: '/career', attributes: { target: '_blank' } }],
  ]);
  const el = generationInventoryToPageMapAndUi(inv, locators).ui.elements[0];
  assert.equal(el?.href, '/career');
  assert.equal(el?.attributes?.target, '_blank');
  assert.equal(generationInventoryToPageMapAndUi(inv).ui.elements[0]?.href ?? null, null);
});
