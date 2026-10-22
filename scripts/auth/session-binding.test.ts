import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  persistSessionWithBinding,
  readSessionBinding,
  resolveBoundStorageStatePath,
  writeSessionBinding,
} from './session-binding';

describe('session binding', () => {
  it('does not reuse storageState across origins', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-auth-bind-'));
    writeSessionBinding(dir, {
      origin: 'https://a.example',
      sessionProfile: 'default',
      artifactFile: 'default.json',
      updatedAt: new Date().toISOString(),
    });
    writeJsonSafe(path.join(dir, 'default.json'), {
      cookies: [{ name: 's', value: 'secret', domain: 'a.example', path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' }],
      origins: [],
    });

    assert.equal(
      resolveBoundStorageStatePath({ baseURL: 'https://b.example/app', sessionDir: dir }),
      null
    );
    assert.ok(
      resolveBoundStorageStatePath({ baseURL: 'https://a.example/app', sessionDir: dir })?.endsWith('default.json')
    );
  });
});

function writeJsonSafe(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value)}\n`, 'utf8');
}

describe('persistSessionWithBinding()', () => {
  it('writes binding metadata without embedding cookie values in binding.json', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-auth-persist-'));
    persistSessionWithBinding(
      dir,
      'default',
      {
        cookies: [{ name: 'qa_fixture_session', value: 'token-value', domain: '127.0.0.1', path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' }],
        origins: [],
      },
      'http://127.0.0.1:4173'
    );
    const binding = readSessionBinding(dir);
    assert.equal(binding?.origin, 'http://127.0.0.1:4173');
    const bindingText = fs.readFileSync(path.join(dir, 'binding.json'), 'utf8');
    assert.doesNotMatch(bindingText, /token-value/);
  });
});
