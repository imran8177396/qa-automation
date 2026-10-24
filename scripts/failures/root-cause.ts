/**
 * Groups raw failure rows and module findings into root-cause defects for the
 * report. One rule on one selector, or one identical normalized error message
 * from the same spec, is one defect. Raw rows are read, never modified.
 */

const BROWSER_PROJECTS = new Set(['chromium', 'firefox', 'webkit']);

export interface RootCauseFailureInput {
  id?: string;
  testId?: string;
  title?: string;
  source?: string;
  evidenceExcerpt?: string;
  evidence?: { specFile?: string; projectName?: string; errorMessage?: string };
}

export interface RootCauseFindingInput {
  id?: string;
  testId?: string;
  rule?: string;
  selector?: string;
  severity?: string;
  impact?: string;
  page?: string;
  pagePath?: string;
  actual?: string;
  detail?: string;
  title?: string;
  expected?: string;
}

export interface RootCauseMember {
  rawId: string;
  area: string;
  signature: string;
  label: string;
  /** Rule id when the row names one (axe:link-name, content-security-policy, …); null for message-only rows. */
  rule: string | null;
  selector: string | null;
  page: string | null;
  browser: string | null;
  severity: string | null;
  impact: string | null;
}

export interface RootCauseGroup<T extends RootCauseMember = RootCauseMember> {
  signature: string;
  label: string;
  areas: string[];
  members: T[];
  pages: string[];
  browsers: string[];
  rawIds: string[];
}

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export function stripAnsi(value: string): string {
  return value.replace(/\u001b\[[0-9;]*m/g, '');
}

/** Removes run-specific parts (URLs, paths, page paths, numbers) so identical causes compare equal. */
export function normalizeMessage(value: string): string {
  return stripAnsi(value)
    .replace(/https?:\/\/[^\s"')]+/g, '<url>')
    .replace(/[A-Za-z]:\\[^\s"']+/g, '<path>')
    .replace(/(^|\s)\/[^\s"'<>]*/g, '$1<page>')
    .replace(/\d+(\.\d+)?/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
}

function firstLine(value: string): string {
  return stripAnsi(value).split(/\r?\n/).find((line) => line.trim())?.trim() ?? '';
}

function firstSelector(value: string): string {
  return text(value).split(', ')[0] ?? '';
}

function pathOf(value: string): string | null {
  const raw = text(value);
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) {
    try {
      return new URL(raw).pathname || '/';
    } catch {
      return raw;
    }
  }
  return raw.startsWith('/') ? raw : `/${raw}`;
}

function browserOf(row: RootCauseFailureInput): string | null {
  const project = text(row.evidence?.projectName).toLowerCase();
  if (BROWSER_PROJECTS.has(project)) return project;
  const tail = text(row.testId).split('::').pop()?.toLowerCase() ?? '';
  return BROWSER_PROJECTS.has(tail) ? tail : null;
}

function pageOfFailure(row: RootCauseFailureInput, message: string): string | null {
  const axePage = message.match(/axe violations on (\S+) \(/);
  if (axePage) return pathOf(axePage[1]!);
  const blockPage = message.match(/^Page: .*\(([^)]+)\)\s*$/m);
  if (blockPage) return pathOf(blockPage[1]!);
  const url = `${text(row.testId)} ${text(row.title)}`.match(/https?:\/\/\S+?(?=::|\s|$)/);
  if (url) return pathOf(url[0]);
  const lead = firstLine(message).replace(/^Error:\s*/, '').match(/^(\/\S*)\s/);
  if (lead) return pathOf(lead[1]!);
  const titleLead = text(row.title).match(/^(\/\S*)\s/);
  return titleLead ? pathOf(titleLead[1]!) : null;
}

function ruleSignature(rule: string, selector: string, description: string): string {
  return selector ? `rule:${rule}|sel:${selector}` : `rule:${rule}|msg:${normalizeMessage(description)}`;
}

/** First line of each soft-recorded responsive check error; every other line belongs to that check. */
export const RESPONSIVE_CHECK_PREFIX = 'Responsive check: ';

const RESPONSIVE_CHECK_LINE = /^(?:Error:\s*)?Responsive check: (.+)$/;

interface ResponsiveCheckBlock {
  check: string;
  body: string;
  symptom: string;
}

function responsiveCheckBlocks(message: string): ResponsiveCheckBlock[] {
  const blocks: Array<{ check: string; lines: string[] }> = [];
  for (const line of message.split(/\r?\n/)) {
    const marker = line.trim().match(RESPONSIVE_CHECK_LINE);
    if (marker) blocks.push({ check: marker[1]!.trim(), lines: [] });
    else blocks[blocks.length - 1]?.lines.push(line);
  }
  return blocks.map(({ check, lines }) => {
    const body = lines.join('\n');
    const element = body.match(/^Affected element: (.+)$/m)?.[1]?.trim();
    const actual = body.match(/^Actual: (.+)$/m)?.[1]?.trim();
    const symptom = actual ? (element ? `${element} — ${actual}` : actual) : firstLine(body) || check;
    return { check, body, symptom };
  });
}

/**
 * One member per root cause found in a failure row. An axe failure that lists several
 * rules yields one member per rule so it merges with the matching findings.json rows.
 * A responsive page test yields one member per failed check, grouped by check + symptom across pages.
 */
export function membersFromFailure(row: RootCauseFailureInput, area: string): RootCauseMember[] {
  const rawId = text(row.id) || text(row.testId) || 'NOT_AVAILABLE';
  const message = stripAnsi(text(row.evidence?.errorMessage) || text(row.evidenceExcerpt) || text(row.title));
  const page = pageOfFailure(row, message);
  const browser = browserOf(row);
  const base = { rawId, area, page, browser, severity: null, rule: null, selector: null };

  const axeLines = [...message.matchAll(/^- ([\w-]+) \(([a-z]+)\): (.+?) — (.+)$/gm)];
  if (axeLines.length) {
    const seen = new Set<string>();
    const members: RootCauseMember[] = [];
    for (const match of axeLines) {
      const rule = `axe:${match[1]}`;
      const selector = firstSelector(match[4]!);
      const signature = ruleSignature(rule, selector, match[3]!);
      if (seen.has(signature)) continue;
      seen.add(signature);
      members.push({
        ...base,
        signature,
        label: `${rule}: ${match[3]!.trim()}`,
        rule,
        selector: selector || null,
        impact: match[2]!,
      });
    }
    return members;
  }

  const checkBlocks = responsiveCheckBlocks(message);
  if (checkBlocks.length) {
    const spec = text(row.evidence?.specFile) || text(row.source);
    const seen = new Set<string>();
    const members: RootCauseMember[] = [];
    for (const block of checkBlocks) {
      const signature = `spec:${spec}|check:${block.check}|msg:${normalizeMessage(block.symptom)}`;
      if (seen.has(signature)) continue;
      seen.add(signature);
      members.push({
        ...base,
        page: pageOfFailure(row, block.body) ?? page,
        signature,
        label: `${block.check}: ${block.symptom}`,
        impact: null,
      });
    }
    return members;
  }

  const rule = message.match(/^Rule: (.+)$/m)?.[1]?.trim();
  if (rule) {
    const selector = message.match(/^Selector: (.+)$/m)?.[1]?.trim() ?? '';
    const actual = message.match(/^Actual: (.+)$/m)?.[1]?.trim() ?? '';
    const expected = message.match(/^Expected: (.+)$/m)?.[1]?.trim() ?? '';
    return [
      {
        ...base,
        signature: ruleSignature(rule, selector, actual),
        label: `${rule}: ${expected || actual || firstLine(message)}`,
        rule,
        selector: selector || null,
        impact: message.match(/^Impact: (.+)$/m)?.[1]?.trim() ?? null,
      },
    ];
  }

  const line = firstLine(message) || text(row.title);
  const spec = text(row.evidence?.specFile) || text(row.source);

  // Stage findings collected as failures use testId `<source>::<rule>::<page>`; key them like the finding itself.
  const idParts = text(row.testId).split('::');
  const stageRule = text(row.title);
  if (!/\.spec\.ts$/.test(spec) && idParts.length >= 3 && stageRule && idParts[1] === stageRule) {
    const actual = message.match(/^Actual: (.+)$/m)?.[1]?.trim() ?? line;
    return [
      { ...base, signature: ruleSignature(stageRule, '', actual), label: `${stageRule}: ${line}`, rule: stageRule, impact: null },
    ];
  }
  return [
    {
      ...base,
      signature: `spec:${spec}|msg:${normalizeMessage(line)}`,
      label: line.replace(/^Error:\s*/, ''),
      impact: null,
    },
  ];
}

export function memberFromFinding(row: RootCauseFindingInput, area: string): RootCauseMember {
  const description = text(row.actual) || text(row.detail) || text(row.title) || text(row.expected);
  const rule = text(row.rule);
  const selector = firstSelector(text(row.selector));
  const page = pathOf(text(row.pagePath) || text(row.page));
  const rawId =
    text(row.id) || text(row.testId) || (rule ? `${rule}@${page ?? 'page not recorded'}` : 'NOT_AVAILABLE');
  return {
    rawId,
    area,
    signature: rule
      ? ruleSignature(rule, selector, description)
      : `area:${area}|msg:${normalizeMessage(description || rawId)}`,
    label: rule ? `${rule}: ${description}` : description || rawId,
    rule: rule || null,
    selector: selector || null,
    page,
    browser: null,
    severity: text(row.severity) || null,
    impact: text(row.impact) || null,
  };
}

function uniqueInOrder(values: Array<string | null>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

/** Groups members by signature, keeping first-seen order. Every member lands in exactly one group. */
export function groupByRootCause<T extends RootCauseMember>(members: T[]): Array<RootCauseGroup<T>> {
  const groups = new Map<string, T[]>();
  for (const member of members) {
    const list = groups.get(member.signature);
    if (list) list.push(member);
    else groups.set(member.signature, [member]);
  }
  return [...groups.entries()].map(([signature, rows]) => ({
    signature,
    label: rows[0]!.label,
    areas: uniqueInOrder(rows.map((row) => row.area)),
    members: rows,
    pages: uniqueInOrder(rows.map((row) => row.page)),
    browsers: uniqueInOrder(rows.map((row) => row.browser)),
    rawIds: uniqueInOrder(rows.map((row) => row.rawId)),
  }));
}
