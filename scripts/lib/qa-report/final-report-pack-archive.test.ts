import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { copyFinalReportPack } from './execution-archive';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-'));
  const packDir = path.join(root, 'docs', 'output', 'qa-test-results', '2026-01-01_10-00-00');
  fs.mkdirSync(packDir, { recursive: true });
  for (const name of ['qa-test-results.docx', 'qa-test-results.html', 'qa-test-results.pdf']) {
    fs.writeFileSync(path.join(packDir, name), `content of ${name}`);
  }
  const base = 'docs/output/qa-test-results/2026-01-01_10-00-00';
  const manifest = path.join(root, 'docs', 'output', 'qa-test-results', 'latest.json');
  fs.writeFileSync(
    manifest,
    JSON.stringify({ docx: `${base}/qa-test-results.docx`, html: `${base}/qa-test-results.html`, pdf: `${base}/qa-test-results.pdf` })
  );
  return { root, packDir, manifest, history: path.join(root, 'reports', 'history', 'RUN-1') };
}

test('the Word, HTML and PDF pack is copied into <history>/report and the originals stay', () => {
  const { root, packDir, manifest, history } = fixture();
  const copied: string[] = [];
  copyFinalReportPack(history, copied, manifest, root);
  assert.deepEqual(copied.sort(), ['report/qa-test-results.docx', 'report/qa-test-results.html', 'report/qa-test-results.pdf']);
  for (const name of ['qa-test-results.docx', 'qa-test-results.html', 'qa-test-results.pdf']) {
    assert.equal(fs.readFileSync(path.join(history, 'report', name), 'utf8'), `content of ${name}`);
    assert.ok(fs.existsSync(path.join(packDir, name)), `${name} must still exist at its original path`);
  }
});

test('a missing manifest or missing files copy nothing and do not throw', () => {
  const { root, history } = fixture();
  const copied: string[] = [];
  copyFinalReportPack(history, copied, path.join(root, 'nope.json'), root);
  assert.deepEqual(copied, []);
  fs.writeFileSync(path.join(root, 'empty.json'), JSON.stringify({ docx: 'docs/missing.docx' }));
  copyFinalReportPack(history, copied, path.join(root, 'empty.json'), root);
  assert.deepEqual(copied, []);
});
