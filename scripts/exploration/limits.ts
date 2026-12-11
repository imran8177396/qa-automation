import type { QaConfig } from '../types';
import type { ExplorationLimits } from './types';

const DEFAULTS: ExplorationLimits = {
  seed: 1,
  maxScenarios: 25,
  maxDepth: 3,
  maxActions: 8,
  maxDurationMs: 180_000,
  maxRepeatPerLocator: 1,
  allowAuthenticated: false,
};

function positiveInt(value: unknown, fallback: number, cap: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(Math.floor(n), cap);
}

export function resolveExplorationLimits(config: QaConfig): ExplorationLimits {
  const raw = config.exploration ?? {};
  return {
    seed: positiveInt(raw.seed, DEFAULTS.seed, 2_147_483_647),
    maxScenarios: positiveInt(raw.maxScenarios, DEFAULTS.maxScenarios, 100),
    maxDepth: positiveInt(raw.maxDepth, DEFAULTS.maxDepth, 8),
    maxActions: positiveInt(raw.maxActions, DEFAULTS.maxActions, 24),
    maxDurationMs: positiveInt(raw.maxDurationMs, DEFAULTS.maxDurationMs, 600_000),
    maxRepeatPerLocator: positiveInt(raw.maxRepeatPerLocator, DEFAULTS.maxRepeatPerLocator, 3),
    allowAuthenticated: raw.allowAuthenticated === true,
  };
}

export function explorationEnabled(config: QaConfig): boolean {
  return config.exploration?.enabled !== false;
}
