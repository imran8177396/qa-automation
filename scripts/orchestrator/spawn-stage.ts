import path from 'path';
import { spawn, spawnSync } from 'child_process';
import { PATHS } from '../lib/paths';
import { logError, logStep, logSuccess, logWarn } from '../lib/logger';
import { applyQaRuntimeEnv } from '../lib/runtime-env';
import { formatStageTimeoutReason, timeoutMsForStageKey } from './stage-timeouts';
import type { StageDefinition, StageResult } from './types';
import { describeSalvage, salvageStagePartialResults } from './salvage-partial-results';
import { stageFailureReason } from './stage-failure-reason';
import { resolveStageOutcome } from './stage-outcome';
import { loadConfig } from '../lib/load-config';
import { DEFAULT_SUSPEND_GAP_MS, formatSuspendedReason, startWatchdog, type WatchdogSnapshot } from './suspend-watch';
import { writeStageStub } from './stage-stubs';

function commandLine(script: string, args: string[]): string {
  return [process.execPath, '--import', 'tsx', script, ...args].join(' ');
}

function stamp(): string {
  return new Date().toISOString();
}

function resolveTimeoutMs(stage: StageDefinition): number {
  if (typeof stage.timeoutMs === 'number' && stage.timeoutMs > 0) return stage.timeoutMs;
  return timeoutMsForStageKey(stage.key);
}

export interface OrchestratorSettings {
  suspendGapMs: number;
  gracefulStopMs: number;
  retrySuspendedOnce: boolean;
}

/** qa.config.json orchestrator.* with safe defaults; never throws. */
export function orchestratorSettings(): OrchestratorSettings {
  let cfg: ReturnType<typeof loadConfig>['orchestrator'];
  try {
    cfg = loadConfig().orchestrator;
  } catch {
    cfg = undefined;
  }
  const seconds = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value * 1000 : fallback;
  return {
    suspendGapMs: seconds(cfg?.suspendGapSeconds, DEFAULT_SUSPEND_GAP_MS),
    gracefulStopMs: seconds(cfg?.gracefulStopSeconds, 10_000),
    retrySuspendedOnce: cfg?.retrySuspendedOnce !== false,
  };
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * POSIX only: every descendant pid of `rootPid`, from one `ps` snapshot.
 * Stage children are not spawned `detached` (so terminal Ctrl+C still reaches them),
 * which means they are not process-group leaders and `kill(-pid)` cannot reach a
 * grandchild. The tree must be read before signalling: once a parent exits, its
 * children are re-parented and no longer appear under `rootPid`.
 */
function listDescendantPids(rootPid: number): number[] {
  const snapshot = spawnSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' });
  if (snapshot.status !== 0 || !snapshot.stdout) return [];
  const childrenOf = new Map<number, number[]>();
  for (const line of snapshot.stdout.split('\n')) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (!Number.isInteger(pid) || !Number.isInteger(ppid) || pid <= 0) continue;
    const siblings = childrenOf.get(ppid) ?? [];
    siblings.push(pid);
    childrenOf.set(ppid, siblings);
  }
  const descendants: number[] = [];
  const seen = new Set<number>([rootPid]);
  const queue = [rootPid];
  while (queue.length > 0) {
    const parent = queue.shift() as number;
    for (const child of childrenOf.get(parent) ?? []) {
      if (seen.has(child)) continue;
      seen.add(child);
      descendants.push(child);
      queue.push(child);
    }
  }
  return descendants;
}

/** POSIX: signal the group (when `pid` leads one) and every listed pid. True when at least one pid was signalled. */
function signalPosixTree(pid: number, pids: Iterable<number>, signal: NodeJS.Signals): boolean {
  let delivered = false;
  try {
    process.kill(-pid, signal);
    delivered = true;
  } catch {
    // Not a group leader (the normal case for stage children); signal pids one by one below.
  }
  for (const target of pids) {
    try {
      process.kill(target, signal);
      delivered = true;
    } catch {
      // Already exited.
    }
  }
  return delivered;
}

/**
 * Stop a stage the polite way first (so it can finish a write), then force it after `graceMs`.
 * POSIX: SIGTERM to the child and every descendant. Windows: taskkill without /F (a console child usually ignores
 * it, which is why the force step follows).
 */
export async function stopProcessTree(pid: number, graceMs: number): Promise<void> {
  if (!Number.isFinite(pid) || pid <= 0) return;
  let tree: number[] = [pid];
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T'], { stdio: 'ignore', windowsHide: true });
  } else {
    tree = [pid, ...listDescendantPids(pid)];
    if (!signalPosixTree(pid, tree, 'SIGTERM')) return;
  }
  const deadline = Date.now() + graceMs;
  while (Date.now() < deadline) {
    if (!tree.some(processAlive)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  killProcessTree(pid, tree);
}

/**
 * Kill a child and its descendants so a hung Playwright teardown cannot block qa:all.
 * `knownPids` (POSIX) adds descendants recorded earlier that may since have been re-parented.
 */
export function killProcessTree(pid: number, knownPids: number[] = []): void {
  if (!Number.isFinite(pid) || pid <= 0) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    return;
  }
  signalPosixTree(pid, new Set([pid, ...knownPids, ...listDescendantPids(pid)]), 'SIGKILL');
}

/** Plan/prerequisite skips prefix BLOCKED or REQUIRES_CONFIGURATION so the status is not a silent NOT_EXECUTED. */
export function inferSkippedStatus(reason: string): StageResult['status'] {
  const text = reason.trim();
  if (text.startsWith('BLOCKED')) return 'BLOCKED';
  if (text.startsWith('REQUIRES_CONFIGURATION')) return 'REQUIRES_CONFIGURATION';
  return 'NOT_EXECUTED';
}

export function skippedResult(stage: StageDefinition, reason: string): StageResult {
  const now = stamp();
  const status = inferSkippedStatus(reason);
  logWarn(`Stage ${stage.id} ${stage.name} ${status} — ${reason}`);
  return {
    id: stage.id,
    key: stage.key,
    name: stage.name,
    status,
    exitCode: null,
    startedAt: now,
    finishedAt: now,
    completedAt: now,
    durationMs: 0,
    reason,
    executedCount: 0,
  };
}

interface ProcessOutcome {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  launchError?: Error;
  timedOut?: boolean;
  timeoutMs?: number;
  /** Heartbeat result: suspended time is excluded from the timeout and flags the stage SUSPENDED. */
  watchdog?: WatchdogSnapshot;
}

/**
 * Shared result-building logic for both the synchronous and concurrent
 * spawn paths — keeps status/logging behavior identical regardless of how
 * the child process was launched.
 */
function finalizeStageResult(input: {
  stage: StageDefinition;
  command: string;
  startedAt: Date;
  finishedAt: Date;
  outcome: ProcessOutcome;
}): StageResult {
  const { stage, command, startedAt, finishedAt, outcome } = input;
  const completedAt = finishedAt.toISOString();
  const durationMs = finishedAt.getTime() - startedAt.getTime();

  if (outcome.launchError && !outcome.timedOut) {
    logError(`${stage.name} could not start — ${outcome.launchError.message}. Continuing.`);
    return {
      id: stage.id,
      key: stage.key,
      name: stage.name,
      status: 'INVALID',
      exitCode: 1,
      startedAt: startedAt.toISOString(),
      finishedAt: completedAt,
      completedAt,
      durationMs,
      reason: outcome.launchError.message,
      command,
    };
  }

  if (outcome.timedOut) {
    const timeoutMs = outcome.timeoutMs ?? resolveTimeoutMs(stage);
    // Keep whatever finished before the limit; the stage is still recorded NOT_RUN, never a PASS.
    const salvaged = salvageStagePartialResults(stage.key, startedAt.getTime());
    const reason =
      formatStageTimeoutReason(stage.key, timeoutMs, salvaged.length > 0) +
      describeSalvage(salvaged) +
      (outcome.watchdog?.suspended ? ` The machine was also suspended for about ${Math.round(outcome.watchdog.suspendedMs / 60_000)} minute(s); that time was not counted toward the limit.` : '');
    logError(`${stage.name} NOT_RUN — ${reason}`);
    const timedOutResult: StageResult = {
      id: stage.id,
      key: stage.key,
      name: stage.name,
      status: 'NOT_RUN',
      exitCode: null,
      startedAt: startedAt.toISOString(),
      finishedAt: completedAt,
      completedAt,
      durationMs,
      reason,
      command,
      ...(outcome.watchdog?.suspended ? { activeDurationMs: outcome.watchdog.activeMs, suspendedMs: outcome.watchdog.suspendedMs } : {}),
    };
    try {
      // So a downstream renderer reads an explicit NOT_RUN, never a missing or stale summary.
      writeStageStub(timedOutResult);
    } catch (stubError) {
      logWarn(`Could not write the stub summary for ${stage.name}: ${stubError instanceof Error ? stubError.message : String(stubError)}`);
    }
    return timedOutResult;
  }

  if (outcome.watchdog?.suspended) {
    const reason = formatSuspendedReason(outcome.watchdog);
    logWarn(`${stage.name} SUSPENDED — ${reason}`);
    return {
      id: stage.id,
      key: stage.key,
      name: stage.name,
      status: 'SUSPENDED',
      exitCode: outcome.exitCode,
      startedAt: startedAt.toISOString(),
      finishedAt: completedAt,
      completedAt,
      durationMs,
      activeDurationMs: outcome.watchdog.activeMs,
      suspendedMs: outcome.watchdog.suspendedMs,
      reason,
      command,
    };
  }

  const killed = outcome.signal != null;
  const processFailed = killed || outcome.exitCode !== 0;
  const processStatus = processFailed ? 'FAIL' : 'PASS';
  const reason = killed
    ? `Process killed (${outcome.signal})`
    : outcome.exitCode === 0
      ? undefined
      : `Exit code ${outcome.exitCode ?? 'null'}`;

  const resolvedOutcome = resolveStageOutcome({ key: stage.key, processStatus, processFailed });

  if (resolvedOutcome.status === 'PASS') logSuccess(`${stage.name} exited 0`);
  else if (resolvedOutcome.status === 'PASS_WITH_FINDINGS') {
    logWarn(`${stage.name} PASS_WITH_FINDINGS — ${resolvedOutcome.reason ?? 'findings below the configured threshold'}`);
  }
  else if (
    resolvedOutcome.status === 'BLOCKED' ||
    resolvedOutcome.status === 'REQUIRES_CONFIGURATION'
  ) {
    logError(
      `${stage.name} ${resolvedOutcome.status} — ${resolvedOutcome.reason ?? reason ?? 'required tool or configuration missing'}. Continuing.`
    );
  } else if (
    resolvedOutcome.status === 'NOT_EXECUTED' ||
    resolvedOutcome.status === 'DRY_RUN' ||
    resolvedOutcome.status === 'RECORDED'
  ) {
    logWarn(`${stage.name} ${resolvedOutcome.status} — ${reason ?? 'zero executed items'}`);
  } else logError(`${stage.name} failed — ${reason ?? resolvedOutcome.status}. Continuing.`);

  return {
    id: stage.id,
    key: stage.key,
    name: stage.name,
    status: resolvedOutcome.status,
    exitCode: outcome.exitCode,
    startedAt: startedAt.toISOString(),
    finishedAt: completedAt,
    completedAt,
    durationMs,
    reason: resolvedOutcome.reason ?? (processFailed && !killed ? stageFailureReason({ key: stage.key, exitCode: outcome.exitCode }) : undefined) ?? reason,
    command,
    executedCount: resolvedOutcome.executedCount,
  };
}

function childEnv(optionsEnv?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...process.env, ...optionsEnv };
  applyQaRuntimeEnv(env);
  return env;
}

/**
 * Runs one stage with live output. The timeout kills the whole process tree
 * (Playwright runner + browsers), not just the direct child — spawnSync's own
 * timeout left those running on Windows, so a 90 min cap ran for 10+ hours.
 */
function runChildStageOnce(
  stage: StageDefinition,
  args: string[] = [],
  options: { env?: NodeJS.ProcessEnv } = {}
): Promise<StageResult> {
  if (!stage.script) {
    return Promise.reject(new Error(`Stage ${stage.key} has no script to spawn`));
  }
  const script = path.join(PATHS.root, stage.script);
  const command = commandLine(script, args);
  const startedAt = new Date();
  const timeoutMs = resolveTimeoutMs(stage);
  logStep(`${stage.id}. ${stage.name}`);
  console.log(command);
  console.log(`Stage timeout: ${Math.round(timeoutMs / 60000)} min (${timeoutMs}ms)`);

  return new Promise<StageResult>((resolve) => {
    const child = spawn(process.execPath, ['--import', 'tsx', script, ...args], {
      stdio: 'inherit',
      cwd: PATHS.root,
      env: childEnv(options.env),
      shell: false,
    });

    let timedOut = false;
    let settled = false;
    const settings = orchestratorSettings();
    const dog = startWatchdog({ timeoutMs, suspendGapMs: settings.suspendGapMs }, () => {
      timedOut = true;
      if (child.pid) void stopProcessTree(child.pid, settings.gracefulStopMs);
    });

    const finish = (outcome: ProcessOutcome) => {
      if (settled) return;
      settled = true;
      const watchdog = dog.stop();
      resolve(finalizeStageResult({ stage, command, startedAt, finishedAt: new Date(), outcome: { ...outcome, watchdog } }));
    };

    child.on('error', (launchError) => {
      finish(
        timedOut
          ? { exitCode: null, signal: null, timedOut: true, timeoutMs, launchError }
          : { exitCode: null, signal: null, launchError }
      );
    });
    child.on('close', (exitCode, signal) => {
      finish(timedOut ? { exitCode, signal, timedOut: true, timeoutMs } : { exitCode, signal });
    });
  });
}

/**
 * Concurrent counterpart to runChildStage, used only for stages tagged with
 * a shared `parallelGroup` (see stages.ts). Output from concurrent stages is
 * captured and flushed per-stage on completion rather than inherited live,
 * so two stages' console output never interleaves mid-line.
 */
function runChildStageAsyncOnce(
  stage: StageDefinition,
  args: string[] = [],
  options: { env?: NodeJS.ProcessEnv } = {}
): Promise<StageResult> {
  if (!stage.script) {
    return Promise.reject(new Error(`Stage ${stage.key} has no script to spawn`));
  }
  const script = path.join(PATHS.root, stage.script);
  const command = commandLine(script, args);
  const startedAt = new Date();
  const timeoutMs = resolveTimeoutMs(stage);
  logStep(`${stage.id}. ${stage.name} (parallel: ${stage.parallelGroup ?? 'n/a'})`);
  console.log(command);
  console.log(`Stage timeout: ${Math.round(timeoutMs / 60000)} min (${timeoutMs}ms)`);

  return new Promise<StageResult>((resolve) => {
    const child = spawn(process.execPath, ['--import', 'tsx', script, ...args], {
      cwd: PATHS.root,
      env: childEnv(options.env),
      shell: false,
    });

    let output = '';
    let timedOut = false;
    let settled = false;

    const settings = orchestratorSettings();
    const dog = startWatchdog({ timeoutMs, suspendGapMs: settings.suspendGapMs }, () => {
      timedOut = true;
      if (child.pid) void stopProcessTree(child.pid, settings.gracefulStopMs);
    });

    child.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString();
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      output += chunk.toString();
    });

    const finish = (outcome: ProcessOutcome) => {
      if (settled) return;
      settled = true;
      const watchdog = dog.stop();
      const finishedAt = new Date();
      console.log(output);
      resolve(finalizeStageResult({ stage, command, startedAt, finishedAt, outcome: { ...outcome, watchdog } }));
    };

    child.on('error', (launchError) => {
      finish(
        timedOut
          ? { exitCode: null, signal: null, timedOut: true, timeoutMs, launchError }
          : { exitCode: null, signal: null, launchError }
      );
    });

    child.on('close', (exitCode, signal) => {
      finish(
        timedOut
          ? { exitCode, signal, timedOut: true, timeoutMs }
          : { exitCode, signal }
      );
    });
  });
}

/**
 * Runs a stage; if the machine slept during it (SUSPENDED) and retrySuspendedOnce is on, runs it once more.
 * A clean second attempt replaces the first and says so in its reason; a second suspension stays SUSPENDED.
 */
export async function withSuspendRetry(
  run: () => Promise<StageResult>,
  retry: boolean = orchestratorSettings().retrySuspendedOnce
): Promise<StageResult> {
  const first = await run();
  if (!retry || first.status !== 'SUSPENDED') return first;
  logWarn(`${first.name} was SUSPENDED — retrying once.`);
  const second = await run();
  if (second.status === 'SUSPENDED') {
    return { ...second, reason: `${second.reason ?? 'SUSPENDED'} Retried once; the machine was suspended again.` };
  }
  const note = `Retried once because the machine was suspended during the first attempt (wall ${Math.round(first.durationMs / 60_000)} min).`;
  return { ...second, reason: second.reason ? `${second.reason} ${note}` : note };
}

export function runChildStage(
  stage: StageDefinition,
  args: string[] = [],
  options: { env?: NodeJS.ProcessEnv } = {}
): Promise<StageResult> {
  return withSuspendRetry(() => runChildStageOnce(stage, args, options));
}

export function runChildStageAsync(
  stage: StageDefinition,
  args: string[] = [],
  options: { env?: NodeJS.ProcessEnv } = {}
): Promise<StageResult> {
  return withSuspendRetry(() => runChildStageAsyncOnce(stage, args, options));
}

export function overallExitCode(results: StageResult[]): number {
  return results.some((row) => row.status === 'FAIL' || row.status === 'INVALID' || row.status === 'PARTIAL')
    ? 1
    : 0;
}
