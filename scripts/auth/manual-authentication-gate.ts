import type { Page } from '@playwright/test';
import { redactSecrets } from '../core/safety-policy';
import { canPromptInteractively, promptLine } from './interactive-prompt';
import { verifyAuthenticationAfterLogin, type LoginVerificationInput } from './login-verifier';

/** Standard blocked reason — never instruct bypass of MFA/CAPTCHA/OTP. */
export const MANUAL_AUTHENTICATION_REQUIRED_REASON = 'Manual authentication step required.';

export const MANUAL_AUTHENTICATION_ENV = 'QA_AUTH_MANUAL_AUTHENTICATION';

export type ManualAuthenticationGateKind =
  | 'CAPTCHA'
  | 'MFA'
  | 'OTP'
  | 'AUTHENTICATOR'
  | 'MANUAL_VERIFICATION';

export interface ManualAuthenticationGate {
  kind: ManualAuthenticationGateKind;
  detail: string;
  source: 'dom' | 'text';
}

const CAPTCHA_PATTERN =
  /captcha|recaptcha|hcaptcha|turnstile|verify you are human|robot check|anti-bot|are you a robot/i;
const MFA_PATTERN =
  /multi[\s-]?factor|two[\s-]?factor|\b2fa\b|mfa\b|authenticator\s+app|approve\s+sign[\s-]?in|push\s+notification/i;
const OTP_PATTERN =
  /one[\s-]?time\s+(?:password|code|passcode)|\botp\b|\btotp\b|verification\s+code|enter\s+(?:the\s+)?code|6[\s-]?digit\s+code/i;
const MANUAL_VERIFY_PATTERN =
  /manual\s+verification|verify\s+your\s+identity|additional\s+verification|complete\s+verification/i;

const DETECT_MANUAL_GATE_DOM = `(() => {
  const hay = (document.body && document.body.innerText ? document.body.innerText : '').slice(0, 8000);
  const lower = hay.toLowerCase();
  const captchaSelectors = [
    '.g-recaptcha',
    '.h-captcha',
    '.cf-turnstile',
    'iframe[src*="recaptcha"]',
    'iframe[src*="hcaptcha"]',
    'iframe[src*="turnstile"]',
    '[data-sitekey]',
  ];
  for (const sel of captchaSelectors) {
    if (document.querySelector(sel)) return { kind: 'CAPTCHA', detail: 'Anti-bot / CAPTCHA control observed in the DOM.', source: 'dom' };
  }
  if (/captcha|recaptcha|hcaptcha|turnstile|robot check|verify you are human/.test(lower)) {
    return { kind: 'CAPTCHA', detail: 'CAPTCHA or anti-bot copy observed on the page.', source: 'text' };
  }
  const otpInput = document.querySelector(
    'input[autocomplete="one-time-code"], input[name*="otp" i], input[name*="totp" i], input[id*="otp" i], input[aria-label*="code" i]'
  );
  if (otpInput) {
    return { kind: 'OTP', detail: 'One-time code input observed — automated OTP entry is not performed.', source: 'dom' };
  }
  if (/one-time|verification code|\\botp\\b|\\btotp\\b|enter.*code|6-digit/.test(lower)) {
    return { kind: 'OTP', detail: 'One-time password / verification code step observed.', source: 'text' };
  }
  if (/authenticator app|approve sign|push notification|\\b2fa\\b|multi-factor|two-factor/.test(lower)) {
    return { kind: 'MFA', detail: 'Multi-factor or authenticator approval step observed.', source: 'text' };
  }
  if (/manual verification|verify your identity|additional verification/.test(lower)) {
    return { kind: 'MANUAL_VERIFICATION', detail: 'Manual identity verification step observed.', source: 'text' };
  }
  return null;
})()`;

export function detectManualAuthenticationGateFromText(text: string): ManualAuthenticationGate | null {
  const blob = redactSecrets(text) as string;
  if (CAPTCHA_PATTERN.test(blob)) {
    return { kind: 'CAPTCHA', detail: 'CAPTCHA or anti-bot mechanism indicated.', source: 'text' };
  }
  if (OTP_PATTERN.test(blob)) {
    return { kind: 'OTP', detail: 'OTP / verification code step indicated.', source: 'text' };
  }
  if (MFA_PATTERN.test(blob)) {
    return { kind: 'MFA', detail: 'Multi-factor or authenticator approval indicated.', source: 'text' };
  }
  if (MANUAL_VERIFY_PATTERN.test(blob)) {
    return { kind: 'MANUAL_VERIFICATION', detail: 'Manual verification step indicated.', source: 'text' };
  }
  return null;
}

export async function detectManualAuthenticationGateOnPage(page: Page): Promise<ManualAuthenticationGate | null> {
  const fromDom = (await page.evaluate(DETECT_MANUAL_GATE_DOM).catch(() => null)) as ManualAuthenticationGate | null;
  if (fromDom?.kind) return fromDom;
  const text = (await page.locator('body').innerText().catch(() => '')).slice(0, 8000);
  const fromText = detectManualAuthenticationGateFromText(text);
  return fromText;
}

export function manualAuthenticationCompletionEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.CI === 'true' || env.CI === '1') return false;
  const flag = env[MANUAL_AUTHENTICATION_ENV]?.trim().toLowerCase();
  if (flag === '1' || flag === 'true' || flag === 'yes') {
    return canPromptInteractively(env);
  }
  return false;
}

export function manualAuthenticationWaitTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.QA_AUTH_MANUAL_TIMEOUT_MS?.trim();
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return 300_000;
}

export function blockedResultForManualGate(
  gate: ManualAuthenticationGate,
  loginPageUrl: string,
  attempted: boolean
): {
  reason: string;
  manualAuthenticationRequired: true;
  manualGateKind: ManualAuthenticationGateKind;
} {
  const detail = redactSecrets(gate.detail) as string;
  return {
    reason: `${MANUAL_AUTHENTICATION_REQUIRED_REASON} (${gate.kind}: ${detail})`,
    manualAuthenticationRequired: true,
    manualGateKind: gate.kind,
  };
}

export function announceManualAuthenticationRequired(gate: ManualAuthenticationGate): void {
  process.stderr.write(
    [
      'MANUAL_AUTHENTICATION_REQUIRED',
      `Gate: ${gate.kind}`,
      MANUAL_AUTHENTICATION_REQUIRED_REASON,
      'Complete the step in the browser. The engine will not bypass CAPTCHA, MFA, OTP, or anti-bot controls.',
      '',
    ].join('\n')
  );
}

/**
 * Polls for authenticated state after the user completes a manual step locally.
 * Never reads or fills OTP/MFA fields.
 */
export async function waitForManualAuthenticationCompletion(
  page: Page,
  input: LoginVerificationInput & { timeoutMs?: number }
): Promise<Awaited<ReturnType<typeof verifyAuthenticationAfterLogin>>> {
  const timeoutMs = input.timeoutMs ?? manualAuthenticationWaitTimeoutMs();
  const started = Date.now();
  let last = await verifyAuthenticationAfterLogin(page, input);
  while (Date.now() - started < timeoutMs) {
    if (last.authenticated) return last;
    await new Promise((resolve) => setTimeout(resolve, 2000));
    last = await verifyAuthenticationAfterLogin(page, input);
  }
  return last;
}

/** Optional Enter-to-continue after manual browser work (local TTY only). */
export async function optionalPromptAfterManualStep(): Promise<void> {
  if (!manualAuthenticationCompletionEnabled()) return;
  await promptLine('Press Enter when authentication is complete in the browser: ').catch(() => undefined);
}
