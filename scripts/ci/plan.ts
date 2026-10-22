/**
 * CI trigger plan. Commands are existing npm scripts.
 * A mandatory regression trigger is never narrowed to a failed-test subset.
 */

export const CI_TRIGGERS = [
  'pull-request-smoke',
  'scheduled-regression',
  'manual',
  'post-deployment',
  'webhook',
] as const;

export type CiTrigger = (typeof CI_TRIGGERS)[number];

export interface CiPlan {
  trigger: CiTrigger;
  commands: string[];
  targeted: boolean;
  mandatoryRegression: boolean;
  exitCode: number;
  reason: string;
}

const SMOKE = ['npm run test:unit', 'npm run test:smoke'];
const REGRESSION = ['npm run test:regression', 'npm run test:e2e', 'npm run test:api'];

export function isCiTrigger(value: string): value is CiTrigger {
  return (CI_TRIGGERS as readonly string[]).includes(value);
}

/**
 * Failed-test ids may add a retest command. They never remove a mandatory
 * regression command.
 */
export function planCiRun(input: {
  trigger: CiTrigger;
  failedTestIds?: string[];
  manualCommand?: string | null;
  postDeployAuthorized?: boolean;
  webhookCommand?: string | null;
}): CiPlan {
  const failed = (input.failedTestIds ?? []).map((id) => id.trim()).filter(Boolean);

  if (input.trigger === 'scheduled-regression') {
    return {
      trigger: input.trigger,
      commands: [...REGRESSION],
      targeted: false,
      mandatoryRegression: true,
      exitCode: 0,
      reason: failed.length
        ? 'Failed-test ids were recorded for retest, but scheduled regression still runs the full mandatory commands.'
        : 'Scheduled regression runs the full mandatory command list.',
    };
  }

  if (input.trigger === 'pull-request-smoke') {
    const commands = [...SMOKE];
    if (failed.length) commands.push('npm run retest');
    return {
      trigger: input.trigger,
      commands,
      targeted: failed.length > 0,
      mandatoryRegression: false,
      exitCode: 0,
      reason: failed.length
        ? 'Smoke commands stay. Retest is added for the recorded failed ids and does not replace smoke.'
        : 'Pull-request smoke runs unit and smoke. It is not the regression suite.',
    };
  }

  if (input.trigger === 'manual') {
    const command = input.manualCommand?.trim() || 'npm run test:smoke';
    if (command === 'npm run test:regression' || command === 'npm run qa:all') {
      return {
        trigger: input.trigger,
        commands: command === 'npm run qa:all' ? ['npm run qa:all'] : [...REGRESSION],
        targeted: false,
        mandatoryRegression: true,
        exitCode: 0,
        reason: 'Manual regression is not narrowed.',
      };
    }
    return {
      trigger: input.trigger,
      commands: [command],
      targeted: false,
      mandatoryRegression: false,
      exitCode: 0,
      reason: 'Manual run uses the requested existing command.',
    };
  }

  if (input.trigger === 'post-deployment') {
    if (input.postDeployAuthorized !== true) {
      return {
        trigger: input.trigger,
        commands: [],
        targeted: false,
        mandatoryRegression: false,
        exitCode: 2,
        reason: 'Post-deployment verification was not authorized. Outcome is NOT_EXECUTED, not a pass.',
      };
    }
    return {
      trigger: input.trigger,
      commands: ['npm run test:production-verification'],
      targeted: false,
      mandatoryRegression: false,
      exitCode: 0,
      reason: 'Authorized post-deployment verification runs the existing production-verification script.',
    };
  }

  const allowed = new Set(['npm run test:smoke', 'npm run test:e2e', 'npm run test:api', 'npm run test:regression']);
  const webhookCommand = input.webhookCommand?.trim() ?? '';
  if (!allowed.has(webhookCommand)) {
    return {
      trigger: 'webhook',
      commands: [],
      targeted: false,
      mandatoryRegression: false,
      exitCode: 2,
      reason: 'Webhook payload did not name an allowlisted npm command. No suite was invented.',
    };
  }
  return {
    trigger: 'webhook',
    commands: webhookCommand === 'npm run test:regression' ? [...REGRESSION] : [webhookCommand],
    targeted: false,
    mandatoryRegression: webhookCommand === 'npm run test:regression',
    exitCode: 0,
    reason: 'Webhook run uses an allowlisted existing command.',
  };
}
