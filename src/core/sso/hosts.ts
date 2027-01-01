/**
 * Browser sign-in (SSO): which web addresses the sign-in window may visit.
 * The window starts on the tenant, and the tenant sends the person on to the
 * organisation's identity provider, so people never have to know its address.
 * Any https page may be shown, but never one with a user name in the address or on
 * an unusual port, and the host being shown is always visible in the window title.
 * Pure rules; the shell applies them to every navigation and redirect.
 */

/** The host name of an https tenant URL, lower case, or null. */
export function tenantHost(tenantUrl: string): string | null {
  try {
    const url = new URL(tenantUrl);
    return url.protocol === "https:" && url.hostname !== "" ? url.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Do two tenant addresses lead to the same server: the same protocol, host and port? An unreadable address never does. */
export function sameServer(a: string, b: string): boolean {
  try {
    const [first, second] = [new URL(a.trim()), new URL(b.trim())];
    return first.host !== "" && first.origin !== "null" && first.origin === second.origin;
  } catch {
    return false;
  }
}

/** Is this a page that people see only after signing in: a page of the tenant that is not a login page? */
export function isAfterSignIn(rawUrl: string, tenant: string): boolean {
  try {
    const url = new URL(rawUrl);
    return url.hostname.toLowerCase() === tenant && !/log-?in|sign-?in|oauth|saml/i.test(url.pathname);
  } catch {
    return false;
  }
}

/** One answer of the tenant, before the redirect in it is followed. */
export interface Answer {
  readonly method: string;
  readonly url: string;
  readonly statusCode: number;
  readonly responseHeaders?: Readonly<Record<string, readonly string[]>> | undefined;
}

/** Where the redirect of a query points, or null. Pages of the sign-in window do not count: their addresses can carry codes. */
export function queryRedirect({ method, url, statusCode, responseHeaders }: Answer): string | null {
  if (method !== "POST" || statusCode < 300 || statusCode >= 400 || !new URL(url).pathname.startsWith("/xmlpserver/")) return null;
  const location = Object.entries(responseHeaders ?? {}).find(([name]) => name.toLowerCase() === "location")?.[1][0];
  return location !== undefined && URL.canParse(location, url) ? new URL(location, url).href : null;
}

export interface Verdict {
  readonly allowed: boolean;
  /** The host that was refused, for the message to the person. Null when allowed or unreadable. */
  readonly refusedHost: string | null;
}

/** May the sign-in window go to this address? Only https, on the default port, with no user name or password in it. */
export function judgeSignInUrl(rawUrl: string): Verdict {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { allowed: false, refusedHost: null };
  }
  const host = url.hostname.toLowerCase();
  const ok = url.protocol === "https:" && host !== "" && url.username === "" && url.password === "" && url.port === "";
  return { allowed: ok, refusedHost: ok || host === "" ? null : host };
}
