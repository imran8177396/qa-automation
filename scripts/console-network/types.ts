export type ConsoleNetworkStatus = 'PASS' | 'FAIL' | 'NOT_RUN';

export type ConsoleNetworkRule = 'console-error' | 'console-error-budget' | 'failed-request';

export interface ConsoleNetworkFinding {
  status: ConsoleNetworkStatus;
  rule: ConsoleNetworkRule | 'console-network-enabled' | 'discovery' | 'target' | 'browser';
  severity: 'high' | 'medium' | 'low' | 'info';
  page: string;
  detail: string;
  /** Failing request URL, so one broken resource groups into one defect across pages. */
  selector?: string;
  expected?: string;
  actual?: string;
}

export interface ConsoleNetworkSummary {
  generatedAt: string;
  target: string | null;
  status: ConsoleNetworkStatus;
  passed: boolean;
  failCount: number;
  passCount: number;
  notRunCount: number;
  pagesChecked: number;
  pagesNotRun: number;
  bySeverity: Record<'high' | 'medium' | 'low' | 'info', number>;
  findings: ConsoleNetworkFinding[];
  disclaimer: string;
  limitations: string[];
}

/** What one page load produced. Collected by the Playwright observer or a test fake. */
export interface PageObservation {
  url: string;
  loaded: boolean;
  loadError?: string;
  /** False when the page did not reach network idle within the settle window. */
  settled: boolean;
  consoleErrors: string[];
  failedResponses: Array<{ url: string; method: string; status: number; resourceType: string }>;
}

export const CONSOLE_NETWORK_DISCLAIMER =
  'Observational check: each crawled page is opened once (GET only, no clicks or form input) and JS console errors and HTTP 4xx/5xx responses are recorded.';

export const CONSOLE_NETWORK_LIMITATIONS = [
  'One page load per crawled page in Chromium — errors that need user interaction, scrolling, or another browser are not observed.',
  'Requests that never get an HTTP status (DNS failure, aborted, blocked) are not counted; only 4xx/5xx responses are.',
  'Third-party requests are recorded and marked third-party; they are not filtered out.',
  'A failing URL is grouped without its query string (cache-busters such as _rsc=); the full URL stays in the finding.',
  'Chromium\'s "Failed to load resource: … status of 4xx/5xx" console line is not counted again when the response is already recorded as failed-request.',
  'Pages that require an authenticated session are NOT_RUN — this check opens pages without a session.',
];
