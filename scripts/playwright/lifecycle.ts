/**
 * Browser and context ownership.
 *
 * `browserContext.newPage: Target page, context or browser has been closed`
 * is thrown by Playwright when newPage runs after the context or browser is
 * already gone. It is not a product assertion. Teardown must close the page
 * before the context and must not replace the original test error when the
 * target is already closed.
 */

export class BrowserLifecycleError extends Error {
  readonly operation: string;

  constructor(operation: string, message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = 'BrowserLifecycleError';
    this.operation = operation;
    if (options?.cause !== undefined) {
      (this as Error & { cause?: unknown }).cause = options.cause;
    }
  }
}

export function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error ?? '');
}

export function isAlreadyClosedError(error: unknown): boolean {
  return /target page, context or browser has been closed|browser has been closed|target closed|browsercontext\.newpage|session closed|connection closed/i.test(
    errorText(error)
  );
}

export interface Closable {
  close: () => Promise<void>;
}

/**
 * Close in caller order (page, then context). An already-closed target is
 * recorded and does not hide the test error that caused teardown.
 */
export async function closeOwned(closers: Array<Closable | null | undefined>): Promise<string[]> {
  const notes: string[] = [];
  for (const closer of closers) {
    if (!closer) continue;
    try {
      await closer.close();
    } catch (error) {
      if (isAlreadyClosedError(error)) {
        notes.push(`already closed: ${errorText(error)}`);
        continue;
      }
      throw error;
    }
  }
  return notes;
}

export async function openOwnedPage<T>(context: { newPage: () => Promise<T> }): Promise<T> {
  try {
    return await context.newPage();
  } catch (error) {
    if (isAlreadyClosedError(error)) {
      throw new BrowserLifecycleError(
        'browserContext.newPage',
        `browserContext.newPage failed because the context or browser was already closed. ${errorText(error)}`,
        { cause: error }
      );
    }
    throw error;
  }
}

export interface WorkerHealthRecord {
  workerIndex: number;
  parallelIndex: number;
  browserName: string;
  connectedAtStart: boolean;
  disconnected: boolean;
  disconnects: number;
  closedContextBeforeNewPage: number;
}

export function createWorkerHealth(input: {
  workerIndex: number;
  parallelIndex: number;
  browserName: string;
  connected: boolean;
}): WorkerHealthRecord {
  return {
    workerIndex: input.workerIndex,
    parallelIndex: input.parallelIndex,
    browserName: input.browserName,
    connectedAtStart: input.connected,
    disconnected: !input.connected,
    disconnects: input.connected ? 0 : 1,
    closedContextBeforeNewPage: 0,
  };
}

export function markBrowserDisconnected(record: WorkerHealthRecord): void {
  record.disconnected = true;
  record.disconnects += 1;
}

export function markClosedContextNewPage(record: WorkerHealthRecord): void {
  record.closedContextBeforeNewPage += 1;
  record.disconnected = true;
}
