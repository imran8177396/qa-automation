import { NOT_AVAILABLE } from '../lib/suite-origin';
import { loadConfig } from '../lib/load-config';
import {
  DEFAULT_CLASSIFICATION_TIMEOUTS_MS,
  timeoutMsFromErrorText,
  isDurationNearTimeout,
  TIMEOUT_PROXIMITY_RATIO,
} from './timeouts';
import { buildEvidenceRefs } from './evidence';
import { isProductDefect } from './product-defects';
import { classifyOwner, summarizeByOwnerClass } from './owner';
import { classifyExecutionFailure } from './execution-category';
import { DNS_FAILURE_TEXT } from './network-text';
import type {
  ClassifiedFailure,
  FailureCheckClassification,
  FailureClass,
  FailureClassificationRule,
  FailureEvidence,
} from './types';

const EVIDENCE_EXCERPT_MAX = 400;

const ANSI_ESCAPE = /\u001b\[[0-9;]*m/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPE, '');
}

export function evidenceExcerptFrom(text: string): string {
  const cleaned = stripAnsi(text).replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned === NOT_AVAILABLE) return NOT_AVAILABLE;
  if (cleaned.length <= EVIDENCE_EXCERPT_MAX) return cleaned;
  return `${cleaned.slice(0, EVIDENCE_EXCERPT_MAX)}…`;
}

function durationValue(evidence: FailureEvidence): number | null {
  return typeof evidence.durationMs === 'number' && Number.isFinite(evidence.durationMs)
    ? evidence.durationMs
    : null;
}

function hasMixedRetryOutcomes(evidence: FailureEvidence): boolean {
  const statuses = evidence.attemptStatuses.map((row) => row.toLowerCase());
  const passed = statuses.some((row) => row === 'passed' || row === 'pass' || row === 'expected');
  const failed = statuses.some(
    (row) => row === 'failed' || row === 'fail' || row === 'timedout' || row === 'unexpected'
  );
  return passed && failed;
}

const NAVIGATION_TEXT =
  /page\.goto|navigation timeout|waiting for navigation|waiting until.*(load|domcontentloaded|networkidle)|net::err_connection_timed_out|tearing down ["']context["']|test timeout/i;

const ELEMENT_TEXT =
  /locator|getbyrole|getbylabel|getbytext|getbyplaceholder|getbytestid|waiting for (locator|selector|element)|element\(s\) not found|tobevisible|tobeattached|tobehidden|tohavecount/i;

const NETWORK_TEXT =
  /econnrefused|enotfound|econnreset|etimedout|eai_again|getaddrinfo|socket hang up|net::err_|dns|network error/i;

const CONSOLE_TEXT = /console\.error|pageerror|page error|uncaught (exception|error) in page/i;

const BROWSER_ENGINE_TEXT =
  /browser logs:|tearing down ["']context["']|setting up ["']page["']|rendercompositor|juggler/i;

const ENVIRONMENT_TEXT =
  /browserType\.launch|executable doesn't exist|browser has been closed|playwright install|browser.*not found|enoent/i;

const FLAKY_TEXT = /\bflaky\b|intermittent|race condition|was not stable/i;

const ASSERTION_TEXT =
  /expect\(|tohave|toequal|tobe\(|tocontain|tobestrict|expected:|received:|actual:|assertion/i;

const TIMEOUT_TEXT = /timeout|timed out/i;
const BASELINE_MISSING_TEXT = /A snapshot doesn't exist at/i;

const CODE_FRAME_OR_STACK = /^\s*(>?\s*\d+\s*\||\|\s*\^|at\s)/;

/**
 * Distinct `Error:` blocks of a combined message. Playwright repeats each soft-assertion
 * message (once plain, once with a code frame); copies are merged and the longer one kept.
 */
export function errorBlocks(message: string): string[] {
  const text = stripAnsi(message ?? '');
  if (!text.trim() || text.trim() === NOT_AVAILABLE) return [];
  const byKey = new Map<string, string>();
  for (const part of text.split(/\r?\n(?=[ \t]*Error: )/)) {
    const lines: string[] = [];
    for (const raw of part.split(/\r?\n/)) {
      if (CODE_FRAME_OR_STACK.test(raw)) break;
      const line = raw.trim();
      if (line) lines.push(line);
    }
    const key = [...new Set(lines)].join('\n');
    if (!key) continue;
    const previous = byKey.get(key);
    if (previous === undefined || part.length > previous.length) byKey.set(key, part);
  }
  return [...byKey.values()];
}

function checkLabel(block: string): string {
  const first = stripAnsi(block).split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? NOT_AVAILABLE;
  return first.replace(/^Error:\s*/, '').slice(0, 200);
}

function prefersNavigation(text: string): boolean {
  return NAVIGATION_TEXT.test(text);
}

interface BlockClassification {
  classification: FailureClass;
  ruleFired: FailureClassificationRule;
  confidence: ClassifiedFailure['confidence'];
  rationale: string;
  owner: ReturnType<typeof classifyOwner>;
  execution: ReturnType<typeof classifyExecutionFailure>;
}

/** Classifies one block from its text. Duration only relabels a timeout the text already names. */
function classifyBlock(evidence: FailureEvidence, requireMissingBaseline: boolean): BlockClassification {
  const text = stripAnsi(`${evidence.errorMessage}\n${evidence.stackTrace}`);
  const durationMs = durationValue(evidence);

  let classification: FailureClass = 'UNKNOWN';
  let ruleFired: FailureClassificationRule = 'INSUFFICIENT_EVIDENCE';
  let confidence: ClassifiedFailure['confidence'] = 'low';
  let rationale = 'Insufficient evidence for a confident classification.';

  if (BASELINE_MISSING_TEXT.test(text) && !requireMissingBaseline) {
    classification = 'BASELINE_MISSING';
    ruleFired = 'ERROR_TEXT_BASELINE_MISSING';
    confidence = 'high';
    rationale = 'No approved visual baseline exists, so none could be compared. Informational, not a failure (visual.requireMissingBaseline is false).';
  } else if (NETWORK_TEXT.test(text) || DNS_FAILURE_TEXT.test(text)) {
    classification = 'NETWORK_ERROR';
    ruleFired = 'ERROR_TEXT_NETWORK';
    confidence = 'high';
    rationale = 'Connection, DNS, or net::ERR_ failure detected in captured error text.';
  } else if (CONSOLE_TEXT.test(text) && !BROWSER_ENGINE_TEXT.test(text)) {
    classification = 'CONSOLE_ERROR';
    ruleFired = 'ERROR_TEXT_CONSOLE';
    confidence = 'medium';
    rationale = 'Page console or pageerror text was captured.';
  } else if (ENVIRONMENT_TEXT.test(text)) {
    classification = 'ENVIRONMENT';
    ruleFired = 'ERROR_TEXT_ENVIRONMENT';
    confidence = 'high';
    rationale = 'Browser or runtime environment failure detected in captured error text.';
  } else if (hasMixedRetryOutcomes(evidence)) {
    classification = 'FLAKY';
    ruleFired = 'MIXED_RETRY_OUTCOMES';
    confidence = 'high';
    rationale = 'The same test recorded both passing and failing attempts.';
  } else if (FLAKY_TEXT.test(text)) {
    classification = 'FLAKY';
    ruleFired = 'ERROR_TEXT_FLAKY';
    confidence = 'medium';
    rationale = 'Error text describes an intermittent or unstable failure.';
  } else if (prefersNavigation(text) || /timeout.*navigation|navigation.*timeout/i.test(text)) {
    classification = 'NAVIGATION_TIMEOUT';
    ruleFired = 'ERROR_TEXT_NAVIGATION_TIMEOUT';
    confidence = 'medium';
    rationale = 'Error text indicates a navigation or page-load timeout.';
  } else if (ELEMENT_TEXT.test(text) && TIMEOUT_TEXT.test(text)) {
    classification = 'ELEMENT_TIMEOUT';
    ruleFired = 'ERROR_TEXT_ELEMENT_TIMEOUT';
    confidence = 'medium';
    rationale = 'Error text indicates an element/locator timeout.';
  } else if (ASSERTION_TEXT.test(text)) {
    classification = 'ASSERTION_FAILURE';
    ruleFired = 'ERROR_TEXT_ASSERTION';
    confidence = 'medium';
    rationale = 'Assertion mismatch after reaching the page — the error text names no timeout.';
  }

  const mentionedTimeout = timeoutMsFromErrorText(text);
  if (
    (classification === 'NAVIGATION_TIMEOUT' || classification === 'ELEMENT_TIMEOUT') &&
    durationMs != null &&
    mentionedTimeout != null &&
    isDurationNearTimeout(durationMs, mentionedTimeout, TIMEOUT_PROXIMITY_RATIO)
  ) {
    ruleFired = classification === 'ELEMENT_TIMEOUT' ? 'TIMEOUT_NEAR_DURATION_ELEMENT' : 'TIMEOUT_NEAR_DURATION_NAVIGATION';
    confidence = 'high';
    rationale = `Error text names a ${mentionedTimeout}ms timeout and the duration ${durationMs}ms is within ${TIMEOUT_PROXIMITY_RATIO * 100}% of it — not an assertion failure.`;
  }

  return {
    classification,
    ruleFired,
    confidence,
    rationale,
    owner: classifyOwner(evidence, classification),
    execution: classifyExecutionFailure({
      errorMessage: evidence.errorMessage,
      stackTrace: evidence.stackTrace,
      durationMs,
    }),
  };
}

export interface ClassifyOptions {
  /** Defaults to visual.requireMissingBaseline from qa.config.json. */
  requireMissingBaseline?: boolean;
}

function configuredRequireMissingBaseline(): boolean {
  try {
    return loadConfig().visual?.requireMissingBaseline === true;
  } catch {
    return false;
  }
}

export function classifyFailure(evidence: FailureEvidence, options: ClassifyOptions = {}): ClassifiedFailure {
  const requireMissingBaseline = options.requireMissingBaseline ?? configuredRequireMissingBaseline();
  const excerptSource = [evidence.errorMessage, evidence.stackTrace]
    .filter((part) => part && part !== NOT_AVAILABLE)
    .join('\n');
  const excerpt = evidenceExcerptFrom(excerptSource);
  const withRefs: FailureEvidence = {
    ...evidence,
    evidenceRefs: evidence.evidenceRefs ?? buildEvidenceRefs(evidence),
  };

  const blocks = errorBlocks(evidence.errorMessage);
  const parts: Array<{ check: string; result: BlockClassification }> =
    blocks.length > 1
      ? blocks.map((block) => ({
          check: checkLabel(block),
          result: classifyBlock({ ...withRefs, errorMessage: block, stackTrace: NOT_AVAILABLE }, requireMissingBaseline),
        }))
      : [{ check: checkLabel(blocks[0] ?? NOT_AVAILABLE), result: classifyBlock(withRefs, requireMissingBaseline) }];
  const chosen =
    parts.find((part) => part.result.owner.ownerClassification === 'APPLICATION') ??
    parts.find((part) => part.result.owner.ownerClassification !== 'UNKNOWN') ??
    parts[0]!;
  const { classification, ruleFired, confidence, rationale, owner, execution } = chosen.result;
  const checks: FailureCheckClassification[] = parts.map((part) => ({
    check: part.check,
    classification: part.result.classification,
    ruleFired: part.result.ruleFired,
    ownerClassification: part.result.owner.ownerClassification,
    ownerRuleFired: part.result.owner.ownerRuleFired,
    ...(part.result.owner.confirmed !== undefined ? { confirmed: part.result.owner.confirmed } : {}),
  }));

  return {
    id: evidence.id,
    testId: evidence.testId,
    source: evidence.source,
    title: evidence.title,
    classification,
    ruleFired,
    ownerClassification: owner.ownerClassification,
    ownerRuleFired: owner.ownerRuleFired,
    ownerRationale: owner.ownerRationale,
    ...(owner.confirmed !== undefined ? { confirmed: owner.confirmed } : {}),
    isProductDefect: isProductDefect({ classification, testId: evidence.testId, evidence: withRefs }),
    evidenceExcerpt: excerpt,
    confidence: owner.confidence !== 'low' ? owner.confidence : confidence,
    rationale,
    evidence: withRefs,
    originalStatus: 'FAIL',
    executionCategory: execution.category,
    timeoutOperation: execution.timeoutOperation,
    retryableInfrastructure: execution.retryable,
    checks,
  };
}

export function classifyFailures(evidence: FailureEvidence[], options: ClassifyOptions = {}): ClassifiedFailure[] {
  const requireMissingBaseline = options.requireMissingBaseline ?? configuredRequireMissingBaseline();
  return evidence.map((row) => classifyFailure(row, { requireMissingBaseline }));
}

export function summarizeByClass(failures: ClassifiedFailure[]): Record<FailureClass, number> {
  const base: Record<FailureClass, number> = {
    ASSERTION_FAILURE: 0,
    BASELINE_MISSING: 0,
    NAVIGATION_TIMEOUT: 0,
    ELEMENT_TIMEOUT: 0,
    NETWORK_ERROR: 0,
    CONSOLE_ERROR: 0,
    ENVIRONMENT: 0,
    FLAKY: 0,
    UNKNOWN: 0,
  };
  for (const row of failures) base[row.classification] += 1;
  return base;
}

export { DEFAULT_CLASSIFICATION_TIMEOUTS_MS, TIMEOUT_PROXIMITY_RATIO, isDurationNearTimeout };
export { summarizeByOwnerClass };
