import type { ReleaseDecisionStatus } from '../metrics/types';

export const CI_OUTCOME_SCHEMA = 'ci-outcome/v1' as const;

export interface CiOutcome {
  schema: typeof CI_OUTCOME_SCHEMA;
  trigger: string;
  exitCode: number;
  releaseDecision: ReleaseDecisionStatus | 'NOT_AVAILABLE';
  artifactLinks: string[];
  commands: string[];
  reason: string;
}

export function buildCiOutcome(input: {
  trigger: string;
  exitCode: number;
  releaseDecision?: ReleaseDecisionStatus | null;
  artifactLinks?: string[];
  commands: string[];
  reason: string;
}): CiOutcome {
  return {
    schema: CI_OUTCOME_SCHEMA,
    trigger: input.trigger,
    exitCode: input.exitCode,
    releaseDecision: input.releaseDecision ?? 'NOT_AVAILABLE',
    artifactLinks: input.artifactLinks ?? [],
    commands: input.commands,
    reason: input.reason,
  };
}
