/**
 * Loading a page under degraded conditions: a slow connection, or with third-party scripts blocked.
 * Pure verdicts (unit-tested); the specs only apply the conditions and report what the browser showed.
 */

/** Chrome's "Slow 3G" preset: about 400 kbps down, 400 ms latency. Throughput is in bytes per second. */
export const SLOW_NETWORK = {
  label: '3G-like (400 kbps down, 400 ms latency)',
  downloadThroughput: 51_200,
  uploadThroughput: 25_600,
  latency: 400,
} as const;

/** How long a heading may take to appear on the slow connection before the check fails. */
export const SLOW_LOAD_BUDGET_MS = 60_000;
/** A load slower than this is reported as a NOTE only; time alone never fails the check. */
export const SLOW_LOAD_NOTE_MS = 30_000;
/** Slow-network checks cover the first pages only: every page at 400 kbps would not fit a suite run. */
export const SLOW_PAGE_LIMIT = 3;

export interface DegradedLoadFacts {
  headingVisible: boolean;
  /** Uncaught page errors (not console.error lines and not failed requests). */
  pageErrors: string[];
  elapsedMs: number;
}

export interface DegradedLoadVerdict {
  status: 'PASS' | 'FAIL';
  detail: string;
  /** Informational lines (for example a slow load); they never change the status. */
  notes: string[];
}

export function judgeSlowLoad(facts: DegradedLoadFacts): DegradedLoadVerdict {
  const seconds = Math.round(facts.elapsedMs / 1000);
  const notes = facts.elapsedMs > SLOW_LOAD_NOTE_MS ? [`Heading took ${seconds}s on ${SLOW_NETWORK.label}.`] : [];
  const problems: string[] = [];
  if (!facts.headingVisible) {
    problems.push(`no heading became visible within ${SLOW_LOAD_BUDGET_MS / 1000}s on ${SLOW_NETWORK.label}`);
  }
  if (facts.pageErrors.length > 0) {
    problems.push(`uncaught page error: ${facts.pageErrors[0]!.slice(0, 200)}`);
  }
  if (problems.length > 0) return { status: 'FAIL', detail: problems.join('; '), notes };
  return { status: 'PASS', detail: `Heading visible after ${seconds}s on ${SLOW_NETWORK.label}, no uncaught errors.`, notes };
}

/** Blocked-third-party checks cover the first pages only; each page is loaded twice (baseline, then blocked). */
export const BLOCKED_PAGE_LIMIT = 5;

/** Requests of these types are the ones a content blocker stops: scripts and background data calls. */
const BLOCKABLE_TYPES = new Set(['script', 'xhr', 'fetch']);

function siteOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
}

/** True when the request is a script or data call to a host that is neither the page's site nor one of its subdomains. */
export function isBlockableThirdParty(resourceType: string, requestUrl: string, pageUrl: string): boolean {
  if (!BLOCKABLE_TYPES.has(resourceType)) return false;
  const host = siteOf(requestUrl);
  const site = siteOf(pageUrl);
  if (!host || !site) return false;
  return host !== site && !host.endsWith(`.${site}`);
}

export interface BlockedLoadFacts {
  headingVisible: boolean;
  /** Uncaught errors seen when the page loaded normally. */
  baselineErrors: string[];
  /** Uncaught errors seen with third-party scripts blocked. */
  blockedErrors: string[];
  blockedRequests: number;
}

export interface BlockedLoadVerdict {
  status: 'PASS' | 'FAIL' | 'NOT_APPLICABLE';
  detail: string;
}

export function judgeBlockedThirdParty(facts: BlockedLoadFacts): BlockedLoadVerdict {
  if (facts.blockedRequests === 0) {
    return { status: 'NOT_APPLICABLE', detail: 'The page made no third-party script or data requests, so there was nothing to block.' };
  }
  const baseline = new Set(facts.baselineErrors);
  const introduced = facts.blockedErrors.filter((message) => !baseline.has(message));
  const problems: string[] = [];
  if (!facts.headingVisible) problems.push('no heading became visible with third-party scripts blocked');
  if (introduced.length > 0) {
    problems.push(`blocking third-party scripts caused an uncaught error that the normal load did not have: ${introduced[0]!.slice(0, 200)}`);
  }
  if (problems.length > 0) return { status: 'FAIL', detail: problems.join('; ') };
  return {
    status: 'PASS',
    detail: `${facts.blockedRequests} third-party script or data request(s) blocked; the heading still renders and no new uncaught error appeared.`,
  };
}
