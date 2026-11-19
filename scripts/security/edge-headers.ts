import { headerValue, pagePathOf } from './probe';
import type { SecurityFinding } from './types';

/**
 * Response-header edge cases read from the single observational GET already made per page: version disclosure,
 * credentialed wildcard CORS, cross-origin isolation headers, and cookie-prefix rules. Nothing is sent beyond that GET.
 * Header values are never copied into a finding, only what was concluded from them.
 */

interface EdgeInput {
  url: string;
  headers: Record<string, string>;
  setCookies: string[];
  isLoopback: boolean;
}

function row(
  input: EdgeInput,
  rule: string,
  status: SecurityFinding['status'],
  severity: SecurityFinding['severity'],
  detail: string,
  expected: string,
  actual: string
): SecurityFinding {
  return { status, rule, severity, detail, page: input.url, pagePath: pagePathOf(input.url), expected, actual };
}

/** A product token followed by a version, such as "nginx/1.18.0" or "PHP/7.4.3". */
const VERSIONED = /[A-Za-z][\w.-]*\/\d+(\.\d+)*|\b\d+\.\d+(\.\d+)?\b/;

function versionDisclosure(input: EdgeInput): SecurityFinding {
  const disclosed = ['server', 'x-powered-by'].filter((name) => VERSIONED.test(headerValue(input.headers, name) ?? ''));
  if (disclosed.length === 0) {
    return row(input, 'version-disclosure', 'PASS', 'info', 'No version number in Server or X-Powered-By', 'no software version in response headers', 'none seen');
  }
  return row(
    input,
    'version-disclosure',
    input.isLoopback ? 'NOTE' : 'WARNING',
    'low',
    `${disclosed.join(' and ')} reveals a software version (value not copied)`,
    'no software version in response headers',
    `version present in ${disclosed.join(', ')}`
  );
}

function corsFinding(input: EdgeInput): SecurityFinding | null {
  const origin = headerValue(input.headers, 'access-control-allow-origin')?.trim();
  if (!origin) return null;
  const credentials = /^true$/i.test(headerValue(input.headers, 'access-control-allow-credentials')?.trim() ?? '');
  if (origin === '*' && credentials) {
    return row(input, 'cors-wildcard', 'WARNING', 'medium', 'CORS allows any origin together with credentials', 'a specific origin when credentials are allowed', 'wildcard origin with credentials');
  }
  if (origin === '*') {
    return row(input, 'cors-wildcard', 'NOTE', 'info', 'CORS allows any origin (without credentials); fine for public content only', 'a specific origin for non-public content', 'wildcard origin');
  }
  return row(input, 'cors-wildcard', 'PASS', 'info', 'CORS names a specific origin', 'no wildcard origin', 'specific origin');
}

function isolationFindings(input: EdgeInput): SecurityFinding[] {
  return [
    ['cross-origin-opener-policy', 'coop'],
    ['cross-origin-resource-policy', 'corp'],
  ].map(([header, rule]) =>
    headerValue(input.headers, header)
      ? row(input, rule, 'PASS', 'info', `${header} is present`, header, 'present')
      : row(input, rule, 'NOTE', 'info', `${header} is absent; optional hardening, not a failure`, header, 'absent')
  );
}

function cookiePrefixFindings(input: EdgeInput): SecurityFinding[] {
  const out: SecurityFinding[] = [];
  for (const raw of input.setCookies) {
    const parts = raw.split(';').map((part) => part.trim());
    const name = parts[0]?.split('=')[0]?.trim() ?? '';
    const attrs = parts.slice(1).map((part) => part.split('=')[0].trim().toLowerCase());
    const problems: string[] = [];
    if (/^__secure-/i.test(name) && !attrs.includes('secure')) problems.push('__Secure- needs Secure');
    if (/^__host-/i.test(name)) {
      if (!attrs.includes('secure')) problems.push('__Host- needs Secure');
      if (attrs.includes('domain')) problems.push('__Host- must not set Domain');
      const path = parts.slice(1).find((part) => /^path=/i.test(part));
      if (!path || path.slice(5).trim() !== '/') problems.push('__Host- needs Path=/');
    }
    if (problems.length > 0) {
      out.push(row(input, 'cookie-prefix', 'WARNING', 'low', `Cookie ${name} breaks its prefix rules: ${problems.join(', ')}; browsers reject it`, 'prefix rules met', problems.join(', ')));
    }
  }
  return out;
}

export function collectEdgeHeaderFindings(input: EdgeInput): SecurityFinding[] {
  const cors = corsFinding(input);
  return [versionDisclosure(input), ...(cors ? [cors] : []), ...isolationFindings(input), ...cookiePrefixFindings(input)];
}
