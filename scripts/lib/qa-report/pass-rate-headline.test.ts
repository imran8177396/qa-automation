import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { canonicalReconciliationNote } from './enterprise-model';

const read = (name: string) => fs.readFileSync(path.join('scripts', 'lib', 'qa-report', name), 'utf8');

test('reconciliation note uses the UI-only value it is given and does not claim security/content', () => {
  const note = canonicalReconciliationNote('91.3% (63/69)');
  assert.match(note, /UI-only subset: 91\.3% \(63\/69\)\./);
  assert.match(note, /not security, SEO or content/);
});

test('UI-only rate is not a KPI tile; it is labelled as a subset inside section 2.6', () => {
  for (const name of ['enterprise-html.ts', 'enterprise-docx.ts']) {
    const src = read(name);
    assert.doesNotMatch(src, /\['UI runs passed \/ run', model\.passRates\.uiFormatted\]/);
    assert.match(src, /UI-only execution rate \(subset of canonical\)/);
    assert.match(src, /reconciliationNote/);
  }
  assert.doesNotMatch(read('build-report.ts'), /UI runs passed \/ run/);
});
