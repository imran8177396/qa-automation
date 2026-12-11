import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { PATHS } from '../../lib/paths';
import { loadConfig } from '../../lib/load-config';
import { writeJson, readJsonIfExists } from '../../discovery/write-json';
import { logError, logStep, logSuccess, logWarn } from '../../lib/logger';
import { classifyMutant, emptyCounts, isDisposableSandbox, scoreFromCounts, type RawMutant } from './classify';
import { buildLabPlan, emptyReport, strykerConfig } from './plan';
import { TEST_FILES, type ClassifiedMutant, type EffectivenessReport } from './types';

const STRYKER_BIN = path.join(PATHS.root, 'node_modules', '@stryker-mutator', 'core', 'bin', 'stryker.js');
const RAW_REPORT = path.join(PATHS.root, 'reports', 'quality', 'stryker-raw.json');
const REPORT = path.join(PATHS.root, 'reports', 'quality', 'effectiveness.json');

function parseBudget(argv: string[]): 'smoke' | 'full' {
  const flag = argv.find((arg) => arg.startsWith('--budget='));
  const value = flag?.slice('--budget='.length);
  if (value === 'full' || value === 'smoke') return value;
  const configured = loadConfig().tests?.effectiveness?.budget;
  return configured === 'full' ? 'full' : 'smoke';
}

function fileHash(file: string): string {
  const abs = path.join(PATHS.root, file);
  return crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
}

function strykerVersion(): string {
  const pkg = path.join(PATHS.root, 'node_modules', '@stryker-mutator', 'core', 'package.json');
  if (!fs.existsSync(pkg)) return 'not-installed';
  const parsed = JSON.parse(fs.readFileSync(pkg, 'utf8')) as { version?: string };
  return parsed.version ?? 'unknown';
}

function nodeMajor(): number {
  return Number(process.versions.node.split('.')[0] ?? 0);
}

function collectMutants(raw: unknown, tests: readonly string[]) {
  const counts = emptyCounts();
  const mutants: ClassifiedMutant[] = [];
  const files = raw && typeof raw === 'object' && 'files' in raw ? (raw as { files?: Record<string, { mutants?: RawMutant[] }> }).files : undefined;
  if (!files) return { counts, mutants };
  for (const [file, body] of Object.entries(files)) {
    for (const mutant of body.mutants ?? []) {
      const row = classifyMutant(file.replace(/\\/g, '/'), mutant, tests);
      counts[row.status] += 1;
      mutants.push(row);
    }
  }
  return { counts, mutants };
}

function runStryker(configPath: string, timeoutMs: number): Promise<{ code: number | null; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [STRYKER_BIN, 'run', configPath], {
      cwd: PATHS.root,
      stdio: 'inherit',
      shell: false,
    });
    const timer = setTimeout(() => {
      child.kill();
      resolve({ code: null, timedOut: true });
    }, timeoutMs);
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, timedOut: false });
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve({ code: null, timedOut: false });
    });
  });
}

function removeSandbox(): void {
  const sandbox = path.join(PATHS.root, '.stryker-tmp');
  if (!isDisposableSandbox(sandbox, PATHS.root)) return;
  fs.rmSync(sandbox, { recursive: true, force: true });
}

async function main(): Promise<number> {
  const started = Date.now();
  const budget = parseBudget(process.argv.slice(2));
  const version = strykerVersion();
  const plan = buildLabPlan(budget);
  fs.mkdirSync(path.dirname(REPORT), { recursive: true });

  if (nodeMajor() < 22 || version === 'not-installed') {
    const report = emptyReport({
      budget,
      toolVersion: version,
      reason:
        nodeMajor() < 22
          ? `Node ${process.versions.node} is below Stryker 10's engines.node >=22. Mutation was not run.`
          : '@stryker-mutator/core is not installed. Mutation was not run.',
      durationMs: Date.now() - started,
    });
    writeJson(REPORT, report);
    logError(report.errors[0] ?? 'Effectiveness lab blocked');
    return 1;
  }

  const before = new Map(plan.mutate.map((file) => [file, fileHash(file)]));
  const configPath = path.join(PATHS.root, 'reports', 'quality', 'stryker.effectiveness.config.json');
  writeJson(configPath, strykerConfig(plan));
  logStep(`Effectiveness lab (${budget}) — Stryker ${version}, Node ${process.versions.node}, sandbox .stryker-tmp, inPlace false`);

  const outcome = await runStryker(configPath, budget === 'full' ? 20 * 60 * 1000 : 8 * 60 * 1000);
  removeSandbox();
  const afterUnchanged = [...before.entries()].every(([file, hash]) => fileHash(file) === hash);

  const raw = readJsonIfExists<unknown>(RAW_REPORT);
  const { counts, mutants } = collectMutants(raw, budget === 'full' ? [...TEST_FILES, 'scripts/exploration/exploration.test.ts'] : TEST_FILES);
  const { score, timeoutRate } = scoreFromCounts(counts);
  const errors: string[] = [];
  if (outcome.timedOut) errors.push('Stryker process exceeded the lab timeout.');
  if (outcome.code !== 0 && !raw) errors.push(`Stryker exited ${outcome.code ?? 'null'} without a JSON report.`);
  if (!afterUnchanged) errors.push('Working tree source changed. The sandbox cleanup did not restore the allowlisted files.');

  const report: EffectivenessReport = {
    generatedAt: new Date().toISOString(),
    tool: 'stryker',
    toolVersion: version,
    budget,
    ran: Boolean(raw) && afterUnchanged,
    score,
    timeoutRate,
    durationMs: Date.now() - started,
    counts,
    mutants,
    exclusions: plan.exclusions,
    errors,
    limitations: [
      'Score is killed / (killed + survived). Timed-out, invalid, and not-run mutants are excluded from the score and reported separately.',
      'A score is not item coverage and not proof that a website is high quality.',
      'Surviving mutants are gaps in the selected tests. Expected behavior was not invented.',
      'fast-check is not installed. Pure-function samples use mulberry32 with a fixed seed and 20 runs.',
      `Operators excluded: StringLiteral, ObjectLiteral, ArrayDeclaration, BlockStatement. Files: ${plan.mutate.join(', ')}.`,
    ],
    sourceUnchanged: afterUnchanged,
    officialCoverage: false,
  };
  writeJson(REPORT, report);
  logStep(
    `killed=${counts.killed} survived=${counts.survived} timed-out=${counts['timed-out']} invalid=${counts.invalid} not-run=${counts['not-run']} score=${score === null ? 'null' : score} timeoutRate=${timeoutRate === null ? 'null' : timeoutRate}`
  );
  if (!report.ran || !afterUnchanged) {
    logError(`Effectiveness lab did not complete cleanly. See ${REPORT}`);
    return 1;
  }
  const survived = mutants.filter((row) => row.status === 'survived');
  if (survived.length > 0) {
    logWarn(`${survived.length} surviving mutant(s) are test gaps, not product defects.`);
    for (const row of survived) logWarn(row.gap ?? row.location);
  }
  logSuccess(`Effectiveness report: ${REPORT}`);
  return 0;
}

if (require.main === module) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
}

export { main };
