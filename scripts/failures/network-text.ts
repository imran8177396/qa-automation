/** Name-resolution and offline errors as Chromium, Firefox, and WebKit word them. */
export const DNS_FAILURE_TEXT =
  /could not resolve hostname|ns_error_unknown_host|err_name_not_resolved|err_internet_disconnected/i;

export function isDnsFailureText(text: string | null | undefined): boolean {
  return DNS_FAILURE_TEXT.test(text ?? '');
}
