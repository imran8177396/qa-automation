import { writeJson } from '../discovery/write-json';
import { PATHS } from '../lib/paths';
import path from 'node:path';
import { isCiTrigger, planCiRun } from './plan';
import { buildCiOutcome } from './outcome';

const triggerEnv = process.env.QA_CI_POST_DEPLOY === 'true' ? 'post-deployment' : process.env.QA_CI_TRIGGER ?? 'manual';
if (!isCiTrigger(triggerEnv)) {
  console.error(`Unknown CI trigger ${triggerEnv}.`);
  process.exit(2);
}

const plan = planCiRun({
  trigger: triggerEnv,
  manualCommand: process.env.QA_CI_COMMAND,
  webhookCommand: process.env.QA_CI_COMMAND,
  postDeployAuthorized: process.env.QA_CI_POST_DEPLOY === 'true',
});
const outcome = buildCiOutcome({
  trigger: plan.trigger,
  exitCode: plan.exitCode,
  commands: plan.commands,
  reason: plan.reason,
  artifactLinks: ['reports/ci/plan.json', 'reports/ci/outcome.json'],
});
const dir = path.join(PATHS.reports.root, 'ci');
writeJson(path.join(dir, 'plan.json'), plan);
writeJson(path.join(dir, 'outcome.json'), outcome);
console.log(plan.reason);
process.exit(plan.exitCode);
