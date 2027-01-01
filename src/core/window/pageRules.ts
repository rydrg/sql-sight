/** What the page of the app may load and ask for. */

export const APP_SCHEME = "app";
export const APP_PAGE_URL = `${APP_SCHEME}://local/index.html`;

/** No remote scripts and no eval. Monaco needs inline styles, blob workers and data: fonts. */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "worker-src 'self' blob:",
  "font-src 'self' data:",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-src 'none'",
  "form-action 'none'",
].join("; ");

/** Only copying text to the clipboard, which the results grid uses and which needs a click or key press to work. */
export function isPermissionAllowed(permission: string, requester: string): boolean {
  if (permission !== "clipboard-sanitized-write") return false;
  try {
    // Compare scheme and host, because the origin of a custom scheme is not reliably reported as text.
    const url = new URL(requester);
    return url.protocol === `${APP_SCHEME}:` && url.hostname === "local";
  } catch {
    return false;
  }
}
