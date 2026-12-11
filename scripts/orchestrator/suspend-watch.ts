/**
 * Stage watchdog. A laptop that sleeps freezes every timer, but the wall clock keeps moving, so a stage can look
 * like it ran for hours. The watchdog ticks on a short heartbeat; a gap far larger than the tick means the machine
 * was suspended. Suspended time is subtracted, so a stage is timed out on ACTIVE time only.
 *
 * Wall time minus CPU time is deliberately NOT used: a stage that waits on the network is mostly idle and would be
 * flagged as suspended on every run.
 */

export interface WatchdogOptions {
  timeoutMs: number;
  /** A gap between ticks at least this long counts as a suspension. */
  suspendGapMs: number;
  intervalMs?: number;
  now?: () => number;
}

export interface WatchdogSnapshot {
  wallMs: number;
  suspendedMs: number;
  activeMs: number;
  suspended: boolean;
  timedOut: boolean;
}

export const DEFAULT_SUSPEND_GAP_MS = 60_000;
export const HEARTBEAT_MS = 1_000;

export class StageWatchdog {
  private readonly startedAt: number;
  private lastTick: number;
  private suspendedMs = 0;
  private readonly now: () => number;
  private readonly intervalMs: number;

  constructor(private readonly options: WatchdogOptions) {
    this.now = options.now ?? Date.now;
    this.intervalMs = options.intervalMs ?? HEARTBEAT_MS;
    this.startedAt = this.now();
    this.lastTick = this.startedAt;
  }

  /** Call on every heartbeat. Returns the state after accounting for any suspension since the last tick. */
  tick(): WatchdogSnapshot {
    const at = this.now();
    const gap = at - this.lastTick;
    if (gap >= this.options.suspendGapMs) this.suspendedMs += Math.max(0, gap - this.intervalMs);
    this.lastTick = at;
    return this.snapshot(at);
  }

  snapshot(at: number = this.now()): WatchdogSnapshot {
    const wallMs = at - this.startedAt;
    const activeMs = Math.max(0, wallMs - this.suspendedMs);
    return {
      wallMs,
      suspendedMs: this.suspendedMs,
      activeMs,
      suspended: this.suspendedMs > 0,
      timedOut: activeMs >= this.options.timeoutMs,
    };
  }
}

/** Starts the heartbeat. `onTimeout` fires once when ACTIVE time reaches the limit. Call stop() when the stage ends. */
export function startWatchdog(
  options: WatchdogOptions,
  onTimeout: () => void
): { stop: () => WatchdogSnapshot; snapshot: () => WatchdogSnapshot } {
  const dog = new StageWatchdog(options);
  let fired = false;
  const timer = setInterval(() => {
    const state = dog.tick();
    if (state.timedOut && !fired) {
      fired = true;
      onTimeout();
    }
  }, options.intervalMs ?? HEARTBEAT_MS);
  // The heartbeat must never keep the orchestrator alive on its own.
  timer.unref?.();
  return {
    stop: () => {
      clearInterval(timer);
      return dog.tick();
    },
    snapshot: () => dog.snapshot(),
  };
}

export function formatSuspendedReason(snapshot: WatchdogSnapshot): string {
  const minutes = (ms: number) => Math.max(1, Math.round(ms / 60_000));
  return `SUSPENDED — the machine was suspended for about ${minutes(snapshot.suspendedMs)} minute(s) while this stage ran (wall ${minutes(snapshot.wallMs)} min, active ${minutes(snapshot.activeMs)} min). The duration is not trustworthy and no product result is implied; rerun the stage.`;
}
