import fs from 'node:fs';
import path from 'node:path';
import type { FullConfig, Reporter, TestCase, TestResult } from '@playwright/test/reporter';

/**
 * Playwright's JSON reporter writes its file only when the run ends, so a stage killed on its time limit loses every
 * finished test. This reporter additionally rewrites a partial file (same shape the report readers use) every few
 * tests, so a timeout can keep what completed. The normal results.json is untouched.
 */
export interface PartialResultsOptions {
  outputFile: string;
  flushEveryTests?: number;
  flushEveryMs?: number;
}

interface RecordedTest {
  test: TestCase;
  results: TestResult[];
}

export interface PartialResultsReport {
  partial: boolean;
  config: { projects: Array<{ name: string }> };
  suites: Array<{
    title: string;
    file: string;
    specs: Array<{
      title: string;
      file: string;
      ok: boolean;
      tests: Array<{
        projectName: string;
        projectId: string;
        annotations: Array<{ type: string; description?: string }>;
        results: Array<{
          status: string;
          duration: number;
          startTime: string;
          retry: number;
          error?: { message?: string; stack?: string };
          errors: Array<{ message?: string; stack?: string }>;
          attachments: Array<{ name: string; contentType: string; path?: string }>;
        }>;
      }>;
    }>;
  }>;
  stats: { startTime: string; expected: number; unexpected: number; skipped: number; flaky: number; duration: number };
}

const OK_OUTCOMES = new Set(['expected', 'flaky', 'skipped']);

function toJsonResult(result: TestResult) {
  return {
    status: result.status,
    duration: result.duration,
    startTime: result.startTime.toISOString(),
    retry: result.retry,
    ...(result.error ? { error: { message: result.error.message, stack: result.error.stack } } : {}),
    errors: result.errors.map((error) => ({ message: error.message, stack: error.stack })),
    attachments: result.attachments.map((attachment) => ({
      name: attachment.name,
      contentType: attachment.contentType,
      ...(attachment.path ? { path: attachment.path } : {}),
    })),
  };
}

/** Pure: builds the partial report from the tests finished so far. */
export function buildPartialReport(input: {
  rootDir: string;
  projects: string[];
  recorded: Iterable<RecordedTest>;
  startedAt: Date;
  now: Date;
  partial: boolean;
}): PartialResultsReport {
  const stats = { expected: 0, unexpected: 0, skipped: 0, flaky: 0 };
  const files = new Map<string, Map<string, PartialResultsReport['suites'][number]['specs'][number]>>();

  for (const { test, results } of input.recorded) {
    const outcome = test.outcome();
    stats[outcome] += 1;
    const file = path.relative(input.rootDir, test.location.file).replaceAll('\\', '/');
    const specs = files.get(file) ?? new Map();
    files.set(file, specs);
    const spec = specs.get(test.title) ?? { title: test.title, file, ok: true, tests: [] };
    specs.set(test.title, spec);
    spec.ok = spec.ok && OK_OUTCOMES.has(outcome);
    const project = test.parent.project();
    spec.tests.push({
      projectName: project?.name ?? '',
      projectId: project?.name ?? '',
      annotations: test.annotations.map((a) => ({ type: a.type, ...(a.description ? { description: a.description } : {}) })),
      results: results.map(toJsonResult),
    });
  }

  return {
    partial: input.partial,
    config: { projects: input.projects.map((name) => ({ name })) },
    suites: [...files.entries()].map(([file, specs]) => ({ title: file, file, specs: [...specs.values()] })),
    stats: { startTime: input.startedAt.toISOString(), duration: input.now.getTime() - input.startedAt.getTime(), ...stats },
  };
}

export default class PartialResultsReporter implements Reporter {
  private outputFile: string;
  private readonly flushEveryTests: number;
  private readonly flushEveryMs: number;
  private rootDir = process.cwd();
  private projects: string[] = [];
  private readonly recorded = new Map<string, RecordedTest>();
  private startedAt = new Date();
  private lastFlushAt = Date.now();
  private sinceFlush = 0;

  constructor(options: PartialResultsOptions) {
    this.outputFile = options.outputFile;
    this.flushEveryTests = options.flushEveryTests ?? 25;
    this.flushEveryMs = options.flushEveryMs ?? 30_000;
  }

  onBegin(config: FullConfig): void {
    this.rootDir = config.rootDir;
    // Like Playwright's own reporters, a relative path is relative to the config directory, not the current directory.
    this.outputFile = path.resolve(config.rootDir, this.outputFile);
    this.projects = config.projects.map((project) => project.name);
    this.startedAt = new Date();
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const entry = this.recorded.get(test.id) ?? { test, results: [] };
    entry.results.push(result);
    this.recorded.set(test.id, entry);
    this.sinceFlush += 1;
    if (this.sinceFlush >= this.flushEveryTests || Date.now() - this.lastFlushAt >= this.flushEveryMs) {
      this.flush(true);
    }
  }

  onEnd(): void {
    this.flush(false);
  }

  printsToStdio(): boolean {
    return false;
  }

  private flush(partial: boolean): void {
    this.sinceFlush = 0;
    this.lastFlushAt = Date.now();
    try {
      const report = buildPartialReport({
        rootDir: this.rootDir,
        projects: this.projects,
        recorded: this.recorded.values(),
        startedAt: this.startedAt,
        now: new Date(),
        partial,
      });
      fs.mkdirSync(path.dirname(this.outputFile), { recursive: true });
      const temp = `${this.outputFile}.tmp`;
      fs.writeFileSync(temp, JSON.stringify(report));
      fs.renameSync(temp, this.outputFile);
    } catch {
      // A reporting problem must never fail or slow the test run.
    }
  }
}
