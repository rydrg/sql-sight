/**
 * Browser sign-in: run the proxy report by its own web address.
 *
 * The SOAP service checks a user name and password in every message and ignores the signed-in
 * session, so it cannot be used after a browser sign-in. The report's address accepts the
 * session's cookies. The query goes in the body of the request, never in the address, so
 * it does not end up in the access logs of a server or proxy. The reply is the report XML itself.
 */


import { err } from "./errors";
import type { BipError, Result } from "./errors";
import { buildEndpointUrl, EXPLAIN_PARAMETER, pathPartProblem, sqlParameters, validateReportPath } from "./request";
import { parseRowset } from "./rowset";
import type { QueryResult } from "./rowset";
import { classifyFault, NO_REPORT_ACCESS } from "./soapResponse";

export const FORM_CONTENT_TYPE = "application/x-www-form-urlencoded; charset=utf-8";
export const SIGN_IN_EXPIRED = "Your browser sign-in has ended. Sign in again: run a query, or open Settings, then Environments.";
const QUERY_FAILED: BipError = { kind: "fault", unexplained: true, message: "BI Publisher could not run this query, and did not say why. Check the names of the tables and columns." };

const BAD_PATH: BipError = { kind: "config", message: "The report path must start with / and be a valid BI Publisher path." };
/** BI Publisher sends people here when they may not open a report, and also when the report does not exist. */
const DENIED_PAGE = "/xmlpserver/deny.jsp";
/** BI Publisher sends people here when a report fails, for example because a table does not exist. The sign-in still works. */
const FAILED_PAGE = "/xmlpserver/viewer/oom.jsp";
/** Pages on the tenant that belong to a login. */
const LOGIN_PATH = /log-?in|log-?on|sign-?in|sign-?on|sso|saml|oauth|cloudgate/i;

/** Is this BI Publisher's own page about a failed report? It is the only redirect whose page is read. */
export function isFailedReportPage(path: string): boolean {
  return path.toLowerCase() === FAILED_PAGE;
}
/** How much of a web page is read to find out what it says. */
const MAX_PAGE = 256 * 1024;

export type ReportRequest =
  | { readonly ok: true; readonly url: string; readonly body: string }
  | { readonly ok: false; readonly error: BipError };

/** The address of the report and the form that runs it. Each part of the path is encoded, so a path can only name a report. */
export function buildReportRequest(tenantUrl: string, reportPath: string, sql: string, explain = false): ReportRequest {
  const endpoint = buildEndpointUrl(tenantUrl);
  if (!endpoint.ok) return endpoint;
  const pathError = validateReportPath(reportPath) ?? pathPartProblem(reportPath);
  if (pathError !== null) return { ok: false, error: pathError };
  let path: string;
  try {
    path = reportPath.slice(1).split("/").map((part) => encodeURIComponent(part)).join("/");
  } catch {
    return { ok: false, error: BAD_PATH };
  }
  const form = new URLSearchParams({
    _xpt: "1", // the document, not the report viewer
    _xmode: "4", // the document only, with no page around it
    _xf: "xml",
    ...Object.fromEntries(sqlParameters(sql)),
    ...(explain ? { [EXPLAIN_PARAMETER]: "1" } : {}),
  });
  return { ok: true, url: `${new URL(endpoint.url).origin}/xmlpserver/${path}`, body: form.toString() };
}

export interface ReportReply {
  readonly status: number;
  readonly text: string;
  /** Where a redirect pointed (the path only). Redirects are never followed. */
  readonly redirectPath?: string | undefined;
}

const expired = (): Result<QueryResult> => err({ kind: "auth", message: SIGN_IN_EXPIRED });

/** Read the reply: the rows, or what the web page that came instead of them means. */
export function readReportReply(reply: ReportReply, maxRows: number): Result<QueryResult> {
  const { status, text } = reply;
  if (status >= 300 && status < 400) return err(readRedirect(reply.redirectPath, text));
  if (status === 401) return expired();
  if (status === 403) return err(NO_REPORT_ACCESS);
  if (isWebPage(text)) return err(readPage(status, text.slice(0, MAX_PAGE)));
  if (status !== 200) return err({ kind: "http", status, message: `BI Publisher returned HTTP ${String(status)}.` });
  return parseRowset(text, { maxRows });
}

function isWebPage(text: string): boolean {
  return /^\s*<(?:!doctype\s+html|html)\b/i.test(text.slice(0, 1000));
}

/** Does this reply mean that the browser sign-in has ended? For requests whose answer is not a report. */
export function signInEnded({ status, text, redirectPath }: ReportReply): boolean {
  if (status >= 300 && status < 400) return redirectPath === undefined || (redirectPath.toLowerCase() !== DENIED_PAGE && !isFailedReportPage(redirectPath) && LOGIN_PATH.test(redirectPath));
  return status === 401 || (isWebPage(text) && isSignInPage(text.slice(0, MAX_PAGE)));
}

/** Only a redirect to another server or to a login page means that the sign-in has ended. */
function readRedirect(path: string | undefined, page: string): BipError {
  if (path === undefined) return { kind: "auth", message: SIGN_IN_EXPIRED };
  if (path.toLowerCase() === DENIED_PAGE) return NO_REPORT_ACCESS;
  if (!isFailedReportPage(path)) return LOGIN_PATH.test(path) ? { kind: "auth", message: SIGN_IN_EXPIRED } : classifyFault("");
  const found = classifyFault(visibleText(page.slice(0, MAX_PAGE)));
  return found.kind === "database" || found.kind === "permission" ? found : QUERY_FAILED;
}

function isSignInPage(page: string): boolean {
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(page)?.[1] ?? "";
  return /\btype\s*=\s*["']?password\b/i.test(page) || /\b(?:sign|log)[\s-]?(?:in|on)\b/i.test(title) || /name\s*=\s*["']?SAMLRe(?:quest|sponse)\b/i.test(page);
}

/** A web page came instead of data: a login page, or a page with an error. */
function readPage(status: number, page: string): BipError {
  if (isSignInPage(page)) return { kind: "auth", message: SIGN_IN_EXPIRED };
  const found = classifyFault(visibleText(page));
  // No password was sent, so a refused login can only mean that the session is not valid.
  if (found.kind === "auth") return { kind: "auth", message: SIGN_IN_EXPIRED };
  if (found.kind === "fault" && status >= 400) return { kind: "http", status, message: `BI Publisher returned HTTP ${String(status)}.` };
  return found;
}

const ENTITIES: Readonly<Record<string, string>> = { lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", "#34": '"', amp: "&" };

/** The text of a page, one line for each element. It is only ever shown as plain text. */
function visibleText(page: string): string {
  return page
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "\n")
    .replace(/&(#?\w+);/g, (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole);
}
