export type MutationClass = 'killed' | 'survived' | 'timed-out' | 'invalid' | 'not-run';

export interface ClassifiedMutant {
  id: string;
  file: string;
  mutator: string;
  status: MutationClass;
  location: string;
  tests: string[];
  gap: string | null;
}

export interface EffectivenessReport {
  generatedAt: string;
  tool: 'stryker';
  toolVersion: string;
  budget: 'smoke' | 'full';
  ran: boolean;
  score: number | null;
  timeoutRate: number | null;
  durationMs: number;
  counts: Record<MutationClass, number>;
  mutants: ClassifiedMutant[];
  exclusions: string[];
  errors: string[];
  limitations: string[];
  sourceUnchanged: boolean;
  officialCoverage: false;
}

export const SMOKE_MUTATE = ['scripts/testing/effectiveness/seed-defect.ts'] as const;

export const FULL_MUTATE = [
  ...SMOKE_MUTATE,
  'scripts/exploration/shrink.ts',
] as const;

export const TEST_FILES = [
  'scripts/testing/effectiveness/seed-defect.test.ts',
  'scripts/testing/effectiveness/property-seed.test.ts',
] as const;

export const EXCLUSIONS = [
  'node_modules',
  'reports',
  'fixtures/site',
  'tests/e2e',
  '.env',
  'dist',
  'generated files',
] as const;
