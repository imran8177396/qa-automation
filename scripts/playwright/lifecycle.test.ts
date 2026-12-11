import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BrowserLifecycleError,
  closeOwned,
  createWorkerHealth,
  isAlreadyClosedError,
  markBrowserDisconnected,
  markClosedContextNewPage,
  openOwnedPage,
} from './lifecycle';

describe('browser lifecycle ownership', () => {
  it('turns newPage on a closed context into a lifecycle error', async () => {
    const closed = {
      async newPage(): Promise<void> {
        throw new Error('browserContext.newPage: Target page, context or browser has been closed');
      },
    };
    await assert.rejects(
      () => openOwnedPage(closed),
      (error: unknown) => {
        assert.ok(error instanceof BrowserLifecycleError);
        assert.equal(error.operation, 'browserContext.newPage');
        assert.match(error.message, /already closed/);
        return true;
      }
    );
  });

  it('closes the page before the context and ignores an already-closed target', async () => {
    const order: string[] = [];
    const notes = await closeOwned([
      {
        async close() {
          order.push('page');
          throw new Error('Target page, context or browser has been closed');
        },
      },
      {
        async close() {
          order.push('context');
        },
      },
    ]);
    assert.deepEqual(order, ['page', 'context']);
    assert.equal(notes.length, 1);
    assert.equal(isAlreadyClosedError(new Error('browser has been closed')), true);
  });

  it('still throws teardown errors that are not a closed browser', async () => {
    await assert.rejects(
      () =>
        closeOwned([
          {
            async close() {
              throw new Error('disk full');
            },
          },
        ]),
      /disk full/
    );
  });

  it('records a worker crash separately from a product result', () => {
    const health = createWorkerHealth({
      workerIndex: 2,
      parallelIndex: 1,
      browserName: 'webkit',
      connected: true,
    });
    assert.equal(health.disconnected, false);
    markBrowserDisconnected(health);
    markClosedContextNewPage(health);
    assert.equal(health.disconnects, 1);
    assert.equal(health.closedContextBeforeNewPage, 1);
    assert.equal(health.browserName, 'webkit');
  });
});
