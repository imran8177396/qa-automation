import readline from 'node:readline';
import type { AuthCredentials } from './types';

/**
 * Interactive terminal credential prompt — local runs only.
 *
 * Security contract:
 * - Password input is hidden: on a TTY, stdin raw mode disables OS echo and this
 *   module echoes nothing (no mask characters either). The typed password is never
 *   displayed, logged, or included in errors.
 * - Username/email is visible while typing but is treated as sensitive test data —
 *   it is never logged or written to report artifacts by this module.
 * - Cancellation (Ctrl+C, empty input) resolves null — never throws credential values.
 *
 * Implementation uses only node:readline / stream public APIs — no prompt dependency.
 */

export interface PromptIO {
  input: NodeJS.ReadableStream & { isTTY?: boolean; setRawMode?: (mode: boolean) => void };
  output: NodeJS.WritableStream;
}

export const AUTH_PROMPT_HEADER = 'Authentication required.';
export const USERNAME_QUESTION = 'Username/Email: ';
export const PASSWORD_QUESTION = 'Password: ';

const defaultIO = (): PromptIO => ({ input: process.stdin, output: process.stdout });

/**
 * True only on a real local terminal outside CI. Pipelines (qa:all) and CI must never
 * block on a prompt — callers gate interactive resolution behind this check.
 * QA_AUTH_INTERACTIVE=false is an explicit local kill switch.
 */
export function canPromptInteractively(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.CI) return false;
  if (env.QA_AUTH_INTERACTIVE === 'false' || env.QA_AUTH_INTERACTIVE === '0') return false;
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

interface KeypressKey {
  sequence?: string;
  name?: string;
  ctrl?: boolean;
  meta?: boolean;
}

/** Visible single-line prompt (username entry). */
export function promptLine(question: string, io: PromptIO = defaultIO()): Promise<string> {
  return new Promise((resolve, reject) => {
    const rl = readline.createInterface({
      input: io.input,
      output: io.output,
      terminal: io.input.isTTY === true,
    });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
    rl.on('error', reject);
  });
}

/**
 * Hidden single-line prompt (password entry). TTY path: raw mode + keypress accumulation,
 * echoing nothing. Non-TTY path (piped input, tests): readline line mode, which never
 * echoes piped data. Resolves null on Ctrl+C.
 */
export function promptHidden(question: string, io: PromptIO = defaultIO()): Promise<string | null> {
  if (io.input.isTTY === true && typeof io.input.setRawMode === 'function') {
    return promptHiddenRaw(question, io);
  }
  return promptLine(question, io);
}

function promptHiddenRaw(question: string, io: PromptIO): Promise<string | null> {
  return new Promise((resolve) => {
    const input = io.input;
    let value = '';
    let done = false;

    const finish = (result: string | null): void => {
      if (done) return;
      done = true;
      input.removeListener('keypress', onKeypress);
      if (typeof input.setRawMode === 'function') input.setRawMode(false);
      if (typeof input.pause === 'function') input.pause();
      io.output.write('\n');
      resolve(result);
    };

    const onKeypress = (str: string | undefined, key: KeypressKey): void => {
      if (key.name === 'return' || key.name === 'enter') {
        finish(value);
        return;
      }
      if (key.ctrl && key.name === 'c') {
        finish(null);
        return;
      }
      if (key.name === 'backspace') {
        value = value.slice(0, -1);
        return;
      }
      if (key.ctrl || key.meta) return;
      if (str) value += str;
    };

    readline.emitKeypressEvents(input);
    input.setRawMode!(true);
    io.output.write(question);
    input.on('keypress', onKeypress);
    input.resume();
  });
}

/**
 * Full interactive credential prompt:
 *
 *   Authentication required.
 *
 *   Username/Email: <visible>
 *   Password: <hidden>
 *
 * Returns null when either value is empty or the user cancels — the caller records
 * BLOCKED with CREDENTIALS_UNAVAILABLE_REASON. Never logs what was typed.
 */
export async function promptForCredentials(io: PromptIO = defaultIO()): Promise<AuthCredentials | null> {
  io.output.write(`${AUTH_PROMPT_HEADER}\n\n`);
  const username = (await promptLine(USERNAME_QUESTION, io)).trim();
  if (!username) return null;
  const password = await promptHidden(PASSWORD_QUESTION, io);
  if (!password) return null;
  return { username, password };
}
