import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { PATHS } from '../lib/paths';
import { overallExitCode, runChildStage } from './spawn-stage';
import type { StageDefinition } from './types';

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitFor(check: () => boolean, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return check();
}

describe('runChildStage timeout', () => {
  it('kills the whole process tree and records NOT_RUN (ENV_ISSUE), not FAIL', async () => {
    const dir = fs.mkdtempSync(path.join(PATHS.root, '.tmp-stage-timeout-'));
    const pidFile = path.join(dir, 'grandchild.pid');
    const script = path.join(dir, 'hang.ts');
    fs.writeFileSync(
      script,
      [
        "import { spawn } from 'node:child_process';",
        "import fs from 'node:fs';",
        "const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
        `fs.writeFileSync(${JSON.stringify(pidFile)}, String(grandchild.pid));`,
        'setInterval(() => {}, 1000);',
        '',
      ].join('\n')
    );

    try {
      const result = await runChildStage({
        id: 99,
        key: 'timeout-probe',
        name: 'Timeout probe',
        script: path.relative(PATHS.root, script),
        timeoutMs: 5000,
        phase: 'execution',
        orchestratorPhase: 'execution' as StageDefinition['orchestratorPhase'],
      });

      assert.equal(result.status, 'NOT_RUN');
      assert.equal(result.exitCode, null);
      assert.match(result.reason ?? '', /ENV_ISSUE/);
      assert.equal(overallExitCode([result]), 0);

      const grandchildPid = Number(fs.readFileSync(pidFile, 'utf8'));
      assert.ok(grandchildPid > 0);
      assert.equal(await waitFor(() => !isAlive(grandchildPid), 5000), true, 'grandchild survived the stage timeout');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
