/**
 * Remembers which page a signed-out visitor was trying to open (for example
 * an invite link to /event/123), so they land there after signing in.
 *
 * Microsoft sign-in leaves the site and comes back to the home page, so the
 * address is kept in sessionStorage (per browser tab) rather than in memory.
 * Only same-site paths are accepted: "/event/123" yes, "//evil.com" or
 * "https://evil.com" no, so the value can never send anyone off the site.
 */
const KEY = 'coordina.returnTo';

export function isSafeReturnPath(url: unknown): url is string {
  return typeof url === 'string' && /^\/(?![/\\])/.test(url) && !url.includes('\\');
}

export function rememberReturnTo(url: string): void {
  if (!isSafeReturnPath(url) || url === '/') return;
  try {
    sessionStorage.setItem(KEY, url);
  } catch {
    // Storage can be disabled (private modes); the visitor just lands on home.
  }
}

/** The remembered page, cleared as it is read so it is only used once. */
export function takeReturnTo(): string | null {
  try {
    const url = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return isSafeReturnPath(url) ? url : null;
  } catch {
    return null;
  }
}

/** True when the remembered page is an event, i.e. the visitor followed an invite link. */
export function hasPendingInvite(): boolean {
  try {
    return /^\/event\//.test(sessionStorage.getItem(KEY) ?? '');
  } catch {
    return false;
  }
}
