import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buttonClickBlockReason, storageChange, writeRequests, type ButtonFacts } from './button-click';

const base: ButtonFacts = { label: 'Services', isSubmit: false, insideForm: false, typeAttribute: null, pageUrl: 'https://cyberify.co/' };

test('a plain navigation or widget button may be pressed', () => {
  assert.equal(buttonClickBlockReason(base), null);
  assert.equal(buttonClickBlockReason({ ...base, label: 'Next slide' }), null);
  assert.equal(buttonClickBlockReason({ ...base, label: 'Toggle menu', typeAttribute: 'button' }), null);
});

test('submit buttons and buttons inside forms are never pressed', () => {
  assert.match(buttonClickBlockReason({ ...base, isSubmit: true })!, /submit/);
  assert.match(buttonClickBlockReason({ ...base, typeAttribute: 'SUBMIT' })!, /submit/);
  assert.match(buttonClickBlockReason({ ...base, insideForm: true })!, /form/);
});

test('commit and destructive labels are never pressed', () => {
  for (const label of ['Buy now', 'Pay', 'Delete account', 'Subscribe', 'Send message', 'Confirm', 'Log out', 'Place order', 'Sign Out']) {
    assert.ok(buttonClickBlockReason({ ...base, label }), label);
  }
});

test('a label that merely contains a blocked word inside another word is allowed', () => {
  assert.equal(buttonClickBlockReason({ ...base, label: 'Reordering tips' }), null);
  assert.equal(buttonClickBlockReason({ ...base, label: 'Payroll services' }), null);
});

test('buttons with another-site, mail or phone destinations are never pressed; same-site is allowed', () => {
  assert.match(buttonClickBlockReason({ ...base, href: 'https://other.example/x' })!, /another site/);
  assert.match(buttonClickBlockReason({ ...base, href: 'mailto:a@b.c' })!, /mail/);
  assert.equal(buttonClickBlockReason({ ...base, href: '/schedule-a-call' }), null);
  assert.equal(buttonClickBlockReason({ ...base, href: 'https://www.cyberify.co/career' }), null);
});

test('writeRequests() keeps only methods that could write', () => {
  const rows = writeRequests([
    { method: 'GET', url: 'https://x/a' },
    { method: 'post', url: 'https://x/b' },
    { method: 'OPTIONS', url: 'https://x/c' },
    { method: 'DELETE', url: 'https://x/d' },
  ]);
  assert.deepEqual(rows.map((row) => row.url), ['https://x/b', 'https://x/d']);
});

test('storageChange() names what changed and tolerates consent buttons', () => {
  const before = { cookies: 'a=1', local: '{}' };
  assert.equal(storageChange(before, before, 'Services'), null);
  assert.match(storageChange(before, { ...before, cookies: 'a=2' }, 'Services')!, /cookies/);
  assert.match(storageChange(before, { cookies: 'a=2', local: '{"x":1}' }, 'Services')!, /cookies and localStorage/);
  assert.equal(storageChange(before, { ...before, cookies: 'a=2' }, 'Accept cookies'), null);
});
