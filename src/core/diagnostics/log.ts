/**
 * Diagnostic log: short lines about how sign-in and requests went, so a failure on
 * another machine can be understood. A line holds an event name and a few plain
 * values: host names, paths without a query, status codes and error codes.
 * It never holds a password, a header, a cookie, a token, a request or response body,
 * a query or a result row. Callers pass only what is safe; this file also strips web
 * addresses and long text from every value, as a second guard.
 */

export type DiagnosticValue = string | number | boolean | null | undefined;
export type DiagnosticFields = Readonly<Record<string, DiagnosticValue>>;

/** Port: record one event. Never throws and never waits. */
export type DiagnosticSink = (event: string, fields?: DiagnosticFields) => void;

export const NO_DIAGNOSTICS: DiagnosticSink = () => undefined;

const MAX_VALUE = 200;

/** Make a value safe for one log line: no addresses with a query, no line breaks, limited length. */
export function cleanValue(value: DiagnosticValue): string {
  if (value === null || value === undefined) return "-";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  const text = value
    // Anything that looks like a web address may carry a query with tokens, or a user name: keep the host and path only.
    .replace(/\bhttps?:\/\/[^\s"'<>]+/gi, (match) => (URL.canParse(match) ? addressShape(match) : stripAddress(match)))
    // A catalog path on its own. Only the name goes, so that the rest of the message can still be read.
    .replace(/\/(?:~|%7e)[^/\s"<>]+/gi, "/~(hidden)")
    .replace(/\s+/g, " ")
    .trim();
  const shown = text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE)}...` : text;
  return shown === "" ? "-" : JSON.stringify(shown);
}

/** For an address that cannot be read as one: cut it at the query, and take out a user name. */
function stripAddress(address: string): string {
  return hidePersonalFolder(address.replace(/[?#;].*$/, "").replace(/^(https?:\/\/)[^/]*@/i, "$1"));
}

/** A report in My Folders has the user name in its path (/~first.last/...). Leave out everything from there. */
function hidePersonalFolder(address: string): string {
  return address.replace(/\/(?:~|%7e).*$/i, "/~(hidden)");
}

/** The host and path of an address, with no query, fragment, session code (";jsessionid=...") or user name. "unreadable" if it is not an address. */
export function addressShape(raw: string): string {
  try {
    const url = new URL(raw);
    return `${url.protocol}//${url.hostname}${url.port === "" ? "" : `:${url.port}`}${hidePersonalFolder(url.pathname.replace(/;.*$/, ""))}`;
  } catch {
    return "unreadable";
  }
}

/** One log line: time, event, then name=value pairs. */
export function formatLine(nowIso: string, event: string, fields: DiagnosticFields = {}): string {
  const pairs = Object.entries(fields)
    .filter(([name]) => /^[a-zA-Z][a-zA-Z0-9_]*$/.test(name))
    .map(([name, value]) => `${name}=${cleanValue(value)}`);
  return [nowIso, event.replace(/[^a-zA-Z0-9._-]/g, "_"), ...pairs].join(" ");
}

/** A short, safe description of a thrown value: its name, its message and any error code. */
export function describeError(error: unknown): { readonly errorName: string; readonly errorMessage: string; readonly errorCode: string } {
  if (!(error instanceof Error)) return { errorName: typeof error, errorMessage: "-", errorCode: "-" };
  const cause: unknown = error.cause;
  const code = (value: unknown): string => {
    if (typeof value !== "object" || value === null || !("code" in value)) return "";
    const raw = (value as { readonly code: unknown }).code;
    return typeof raw === "string" || typeof raw === "number" ? String(raw) : "";
  };
  const causeMessage = cause instanceof Error ? cause.message : "";
  return {
    errorName: error.name,
    errorMessage: causeMessage === "" ? error.message : `${error.message} (cause: ${causeMessage})`,
    errorCode: code(error) || code(cause) || "-",
  };
}
