import { NOT_AVAILABLE } from '../suite-origin';

/** Target URL for report headers: the resolved run target first, then the configured website, else NOT_AVAILABLE. */
export function displayTargetUrl(resolved: string | undefined | null, configured: string | undefined | null): string {
  return resolved?.trim() || configured?.trim() || NOT_AVAILABLE;
}

/** "Public website — <url>" without a dangling dash when no URL is known. */
export function displayEnvironment(targetUrl: string): string {
  return `Public website — ${targetUrl}`;
}
