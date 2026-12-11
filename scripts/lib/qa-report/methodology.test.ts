import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMethodologyItems, isEngineCaveatReason } from './methodology';
import { numberSections } from './section-manifest';

const model = {
  playwright: { engineCaveats: ['WebKit is not iOS Safari.', 'Chromium is not Android Chrome.'] },
  accessibility: { disclaimer: 'Automated accessibility is not a complete WCAG audit.' },
  security: { disclaimer: 'Not a penetration test.' },
  content: { disclaimer: '' },
  failureAnalysis: { disclaimer: 'Classifications are evidence-based and are not defect tickets.' },
  retest: { disclaimer: 'Classifications are evidence-based and are not defect tickets.' },
};

test('methodology lists each disclaimer once', () => {
  const items = buildMethodologyItems(model);
  assert.equal(items.filter((item) => /not defect tickets/.test(item)).length, 1);
  assert.equal(items.filter((item) => /not iOS Safari/.test(item)).length, 1);
  assert.ok(items.some((item) => /penetration test/.test(item)));
  assert.ok(items.some((item) => /WCAG/.test(item)));
});

test('2.0 is numbered before 2.1 and does not shift the other Layer 2 numbers', () => {
  const rows = numberSections();
  const by = Object.fromEntries(rows.map((row) => [row.id, row.number]));
  assert.equal(by['methodology'], '2.0');
  assert.equal(by['project-info'], '2.1');
  assert.equal(by['playwright'], '2.6');
});

test('a per-browser reason that is only the engine caveat is replaced by the reference', () => {
  assert.equal(isEngineCaveatReason('WebKit is not iOS Safari. Chromium is not Android Chrome.'), true);
  assert.equal(isEngineCaveatReason(''), true);
  assert.equal(isEngineCaveatReason('Browser launch failed'), false);
});
