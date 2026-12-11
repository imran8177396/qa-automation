import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NOT_AVAILABLE } from '../suite-origin';
import { displayEnvironment, displayTargetUrl } from './target-display';

test('resolved target wins over an empty configured website', () => {
  assert.equal(displayTargetUrl('https://www.example.com', ''), 'https://www.example.com');
});

test('configured website is used when nothing was resolved', () => {
  assert.equal(displayTargetUrl('  ', 'https://cfg.example.com'), 'https://cfg.example.com');
});

test('no URL at all is NOT_AVAILABLE, never blank', () => {
  assert.equal(displayTargetUrl(undefined, ''), NOT_AVAILABLE);
  assert.equal(displayEnvironment(NOT_AVAILABLE), `Public website — ${NOT_AVAILABLE}`);
});
