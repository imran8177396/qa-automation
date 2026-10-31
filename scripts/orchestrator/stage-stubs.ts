import fs from 'fs';
import path from 'path';
import { writeJson } from '../discovery/write-json';
import { PATHS } from '../lib/paths';
import type { StageResult } from './types';

/**
 * Where each stage's own summary normally lands. A stage that is stopped before writing one gets a stub here so a
 * downstream renderer reads an explicit NOT_RUN instead of finding nothing (or a stale file from an older run).
 */
export const STAGE_PRIMARY_SUMMARY: Readonly<Record<string, string>> = {
  preflight: path.join(PATHS.reports.root, 'preflight.json'),
  dependencies: path.join(PATHS.reports.dependencies, 'summary.json'),
  visual: path.join(PATHS.reports.visual, 'summary.json'),
  responsive: path.join(PATHS.reports.responsive, 'summary.json'),
  'cross-browser': path.join(PATHS.reports.crossBrowser, 'summary.json'),
  accessibility: path.join(PATHS.reports.accessibility, 'summary.json'),
  security: path.join(PATHS.reports.security, 'summary.json'),
  seo: path.join(PATHS.reports.seo, 'summary.json'),
  content: path.join(PATHS.reports.content, 'summary.json'),
  'console-network': path.join(PATHS.reports.consoleNetwork, 'summary.json'),
  workflows: path.join(PATHS.reports.workflows, 'summary.json'),
  smoke: path.join(PATHS.reports.smoke, 'summary.json'),
  regression: path.join(PATHS.reports.regression, 'summary.json'),
  localization: path.join(PATHS.reports.localization, 'summary.json'),
};

export interface StageStub {
  schema: 'stage-stub/v1';
  stub: true;
  key: string;
  stage: string;
  status: StageResult['status'];
  reason: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  /** Set when an older summary was moved aside (never deleted) to make room for this stub. */
  previousSummaryMovedTo?: string;
}

export function buildStageStub(result: Pick<StageResult, 'key' | 'name' | 'status' | 'reason' | 'startedAt' | 'completedAt' | 'durationMs'>): StageStub {
  return {
    schema: 'stage-stub/v1',
    stub: true,
    key: result.key,
    stage: result.name,
    status: result.status,
    reason: result.reason ?? 'stage was stopped before it wrote results',
    startedAt: result.startedAt,
    completedAt: result.completedAt,
    durationMs: result.durationMs,
  };
}

function isOlderThan(file: string, iso: string): boolean {
  try {
    return fs.statSync(file).mtimeMs < new Date(iso).getTime();
  } catch {
    return false;
  }
}

/**
 * Writes the stub(s) for a stage that timed out. Always writes reports/orchestrator/stage-stubs/<key>.json. Also
 * writes the stage's primary summary path when that file is missing, or left over from an earlier run (the old
 * file is renamed, not deleted). A summary this run already wrote is left untouched.
 */
export function writeStageStub(
  result: Pick<StageResult, 'key' | 'name' | 'status' | 'reason' | 'startedAt' | 'completedAt' | 'durationMs'>,
  options: { reportsRoot?: string; primaryPath?: string | null } = {}
): { stubPath: string; primaryPath: string | null } {
  const stubDir = path.join(options.reportsRoot ?? PATHS.reports.root, 'orchestrator', 'stage-stubs');
  fs.mkdirSync(stubDir, { recursive: true });
  const stub = buildStageStub(result);
  const stubPath = path.join(stubDir, `${result.key}.json`);

  const primary = options.primaryPath === undefined ? STAGE_PRIMARY_SUMMARY[result.key] ?? null : options.primaryPath;
  let primaryWritten: string | null = null;
  if (primary) {
    const exists = fs.existsSync(primary);
    if (!exists || isOlderThan(primary, result.startedAt)) {
      if (exists) {
        const moved = primary.replace(/\.json$/, `.stale-${Date.now()}.json`);
        fs.renameSync(primary, moved);
        stub.previousSummaryMovedTo = path.basename(moved);
      }
      fs.mkdirSync(path.dirname(primary), { recursive: true });
      writeJson(primary, stub);
      primaryWritten = primary;
    }
  }
  writeJson(stubPath, stub);
  return { stubPath, primaryPath: primaryWritten };
}
