import type { EffectivenessReport } from './types';
import { EXCLUSIONS, FULL_MUTATE, SMOKE_MUTATE, TEST_FILES } from './types';

export interface LabPlan {
  budget: 'smoke' | 'full';
  mutate: string[];
  testCommand: string;
  inPlace: false;
  tempDirName: '.stryker-tmp';
  cleanTempDir: 'always';
  concurrency: 1;
  timeoutMS: number;
  exclusions: string[];
}

export function buildLabPlan(budget: 'smoke' | 'full'): LabPlan {
  const mutate = budget === 'full' ? [...FULL_MUTATE] : [...SMOKE_MUTATE];
  const tests = budget === 'full'
    ? [...TEST_FILES, 'scripts/exploration/exploration.test.ts']
    : [...TEST_FILES];
  return {
    budget,
    mutate,
    testCommand: `node --import tsx --test ${tests.join(' ')}`,
    inPlace: false,
    tempDirName: '.stryker-tmp',
    cleanTempDir: 'always',
    concurrency: 1,
    timeoutMS: budget === 'full' ? 60000 : 20000,
    exclusions: [...EXCLUSIONS],
  };
}

export function strykerConfig(plan: LabPlan): Record<string, unknown> {
  return {
    $schema: './node_modules/@stryker-mutator/core/schema/stryker-schema.json',
    packageManager: 'npm',
    testRunner: 'command',
    commandRunner: { command: plan.testCommand },
    mutate: plan.mutate,
    mutator: {
      excludedMutations: ['StringLiteral', 'ObjectLiteral', 'ArrayDeclaration', 'BlockStatement'],
    },
    inPlace: false,
    tempDirName: plan.tempDirName,
    cleanTempDir: 'always',
    concurrency: plan.concurrency,
    timeoutMS: plan.timeoutMS,
    timeoutFactor: 1.5,
    dryRunTimeoutMinutes: plan.budget === 'full' ? 5 : 2,
    coverageAnalysis: 'off',
    disableTypeChecks: true,
    ignorePatterns: ['reports', 'docs', 'fixtures/site', 'discovery', 'visual-baselines'],
    reporters: ['clear-text', 'json'],
    jsonReporter: { fileName: 'reports/quality/stryker-raw.json' },
    thresholds: { high: 100, low: 0, break: null },
    fileLogLevel: 'off',
  };
}

export function emptyReport(input: {
  budget: 'smoke' | 'full';
  toolVersion: string;
  reason: string;
  durationMs: number;
}): EffectivenessReport {
  return {
    generatedAt: new Date().toISOString(),
    tool: 'stryker',
    toolVersion: input.toolVersion,
    budget: input.budget,
    ran: false,
    score: null,
    timeoutRate: null,
    durationMs: input.durationMs,
    counts: { killed: 0, survived: 0, 'timed-out': 0, invalid: 0, 'not-run': 0 },
    mutants: [],
    exclusions: [...EXCLUSIONS],
    errors: [input.reason],
    limitations: [
      'Mutation score is not item coverage and not a website quality result.',
      'Surviving mutants are test gaps. They are not confirmed product defects.',
      'The lab does not mutate third-party websites.',
    ],
    sourceUnchanged: true,
    officialCoverage: false,
  };
}
