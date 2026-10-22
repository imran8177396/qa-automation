import type { Page } from '@playwright/test';

export type LoginFailureCategory =
  | 'invalid_credentials'
  | 'account_locked'
  | 'authentication_failed'
  | 'login_failed'
  | 'unknown';

export interface LoginFailurePattern {
  id: string;
  category: LoginFailureCategory;
  /** Case-insensitive; Unicode-aware where supported. */
  pattern: RegExp;
}

/** Default patterns — extensible via qa.config.json auth.loginFailurePatterns (regex strings). */
export const DEFAULT_LOGIN_FAILURE_PATTERNS: LoginFailurePattern[] = [
  { id: 'invalid-credentials-en', category: 'invalid_credentials', pattern: /invalid\s+(user(name)?|credentials?|password|email)/iu },
  { id: 'incorrect-credentials-en', category: 'invalid_credentials', pattern: /incorrect\s+(password|username|user|email)/iu },
  { id: 'wrong-credentials-en', category: 'invalid_credentials', pattern: /wrong\s+(password|username|user|email)/iu },
  { id: 'login-failed-en', category: 'login_failed', pattern: /login\s+failed/iu },
  { id: 'auth-failed-en', category: 'authentication_failed', pattern: /authentication\s+failed/iu },
  { id: 'account-locked-en', category: 'account_locked', pattern: /account\s+(is\s+)?locked|lockout|too many attempts/iu },
  { id: 'invalid-credentials-es', category: 'invalid_credentials', pattern: /credenciales?\s+(inv[aá]lidas?|incorrectas?)/iu },
  { id: 'invalid-credentials-fr', category: 'invalid_credentials', pattern: /identifiants?\s+(incorrects?|invalides?)/iu },
  { id: 'invalid-credentials-de', category: 'invalid_credentials', pattern: /(ung[uü]ltig|falsch)(e|er|es)?\s+(passwort|anmeldedaten|zugang)/iu },
];

export function compileLoginFailurePatterns(extraPatternStrings?: string[]): LoginFailurePattern[] {
  const compiled = [...DEFAULT_LOGIN_FAILURE_PATTERNS];
  if (!extraPatternStrings?.length) return compiled;
  for (const raw of extraPatternStrings) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      compiled.push({
        id: `custom-${compiled.length}`,
        category: 'unknown',
        pattern: new RegExp(trimmed, 'iu'),
      });
    } catch {
      /* invalid regex in config — skip silently; preflight does not validate these yet */
    }
  }
  return compiled;
}

export interface LoginFailureDetection {
  failed: boolean;
  category?: LoginFailureCategory;
  patternId?: string;
  /** Safe summary for reports — never includes credential values or full page text. */
  reason?: string;
}

async function visibleMessageText(page: Page): Promise<string> {
  const parts: string[] = [];
  const alertText = await page
    .locator('[role="alert"], [aria-live="assertive"], [aria-live="polite"]')
    .allInnerTexts()
    .catch(() => [] as string[]);
  parts.push(...alertText);
  const bodySnippet = await page
    .locator('body')
    .innerText()
    .catch(() => '');
  parts.push(bodySnippet.slice(0, 4000));
  return parts.join('\n');
}

export async function detectLoginFailure(
  page: Page,
  patterns: LoginFailurePattern[] = DEFAULT_LOGIN_FAILURE_PATTERNS
): Promise<LoginFailureDetection> {
  const haystack = await visibleMessageText(page);
  for (const entry of patterns) {
    if (!entry.pattern.test(haystack)) continue;
    return {
      failed: true,
      category: entry.category,
      patternId: entry.id,
      reason: `Login failure signal matched pattern "${entry.id}" (${entry.category})`,
    };
  }
  return { failed: false };
}
