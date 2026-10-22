import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  BROWSER_LAUNCH_PROBE_ENV,
  browserLaunchProbeSkips,
  probeBrowserLaunches,
  writeBrowserLaunchProbe,
  type BrowserLauncher,
} from './browser-launch-probe';

function tempProbeFile(): string {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'launch-probe-')), 'browser-launch.json');
}

describe('browser launch probe', () => {
  it('records PASS with version and FAIL with the first error line', async () => {
    const launcher: BrowserLauncher = async (browser) => {
      if (browser === 'webkit') throw new Error('browserType.launch: Target closed\n  at stack line');
      if (browser === 'firefox') throw new Error('browserContext.newPage: Target page, context or browser has been closed');
      return '151.0';
    };
    const report = await probeBrowserLaunches({
      browsers: ['chromium', 'firefox', 'webkit'],
      executionId: 'EXEC-1',
      launcher,
    });
    assert.equal(report.executionId, 'EXEC-1');
    assert.deepEqual(
      report.browsers.map((row) => [row.browser, row.status, row.version, row.reason]),
      [
        ['chromium', 'PASS', '151.0', null],
        ['firefox', 'FAIL', null, 'browserContext.newPage: Target page, context or browser has been closed'],
        ['webkit', 'FAIL', null, 'browserType.launch: Target closed'],
      ]
    );
  });

  it('fails a launcher that never settles instead of hanging', async () => {
    const launcher: BrowserLauncher = () => new Promise<string>(() => undefined);
    const report = await probeBrowserLaunches({ browsers: ['webkit'], launcher, timeoutMs: 10 });
    assert.equal(report.browsers[0].status, 'FAIL');
    assert.match(report.browsers[0].reason ?? '', /did not finish within 20ms/);
  });

  it('turns FAIL rows into NOT_RUN skips only when qa:all set the env var', async () => {
    const launcher: BrowserLauncher = async (browser) => {
      if (browser === 'webkit') throw new Error('launch failed');
      return '1.0';
    };
    const file = tempProbeFile();
    writeBrowserLaunchProbe(await probeBrowserLaunches({ browsers: ['chromium', 'webkit'], launcher }), file);

    const skips = browserLaunchProbeSkips({ [BROWSER_LAUNCH_PROBE_ENV]: file });
    assert.equal(skips.length, 1);
    assert.equal(skips[0].browser, 'webkit');
    assert.match(skips[0].reason, /^NOT_RUN/);
    assert.match(skips[0].reason, /launch failed/);
    assert.doesNotMatch(skips[0].reason, /\bPASS\b|\bFAIL\b/);

    assert.deepEqual(browserLaunchProbeSkips({}), []);
    assert.deepEqual(browserLaunchProbeSkips({ [BROWSER_LAUNCH_PROBE_ENV]: `${file}.missing` }), []);
  });
});
