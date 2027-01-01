/**
 * The BI Publisher client. One call, runQuery, does everything in order:
 * validate the SQL (SELECT only), add the row limit, read the password from the
 * credential store, build and send the request, read the reply, decode the report
 * and parse the rows. The network and the password store sit behind ports, so the
 * whole path is tested without either. Every failure comes back as a typed error.
 */

import { decodeBase64Utf8 } from "../util/base64";
import { applyRowLimit } from "../sql/rowLimit";
import { validateSelectOnly } from "../sql/validator";
import { err, ok } from "./errors";
import type { BipError, Result } from "./errors";
import { buildReportRequest, FORM_CONTENT_TYPE, readReportReply } from "./reportAddress";
import { basicAuthHeader, buildEndpointUrl, buildRunReportRequest, buildWssRequest, CONTENT_TYPE, myFoldersProblem, SOAP_ACTION, userNameProblem, WSS_CONTENT_TYPE } from "./request";
import { ERROR_COLUMN } from "./reportFiles";
import { parseRowset } from "./rowset";
import type { QueryResult } from "./rowset";
import { classifyFault, parseSoapResponse } from "./soapResponse";

/** Largest response body accepted (bytes). Protects memory; well above the tested 100,000-row result. */
export const MAX_RESPONSE_BYTES = 64 * 1024 * 1024;
export const MAX_TIMEOUT_MS = 60 * 60 * 1000;

/** Port: the HTTP transport. The shell supplies an implementation; tests supply a fake. TLS validation is its job and is never turned off. */
export interface HttpRequest {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  /** Sent instead of `body`: a form with a file in it. */
  readonly bytes?: Uint8Array<ArrayBuffer>;
  /** Default: POST. A GET sends no body. */
  readonly method?: "GET";
  readonly signal: AbortSignal;
}

export interface HttpResponse {
  readonly status: number;
  /** Text, or its UTF-8 bytes. A transport gives bytes, so a large reply becomes text only on the worker thread. */
  readonly body: string | Uint8Array<ArrayBuffer>;
  /** For a redirect on the same server: the path it pointed to, with no host or query. It is not followed; only BI Publisher's page about a failed report is read, into `body`. */
  readonly redirectPath?: string;
  /** "report": the report XML itself (browser sign-in). Set by the client. Default: a SOAP message. */
  readonly format?: "report";
}

/** The body as text, or only its start. */
export function bodyText({ body }: HttpResponse, bytes?: number): string {
  return typeof body === "string" ? body.slice(0, bytes) : new TextDecoder("utf-8").decode(bytes === undefined ? body : body.subarray(0, bytes));
}

export interface HttpTransport {
  post(request: HttpRequest): Promise<HttpResponse>;
}

export interface BipConnection {
  readonly tenantUrl: string;
  readonly reportPath: string;
  readonly username: string;
  /** "session": the report's own address is called with the cookies of the browser sign-in, with no user name or password. "basic": the newer SOAP service, with the password only in the header. Default "password": the older SOAP service. */
  readonly auth?: "password" | "basic" | "session";
  /** Reads the password at call time (from the credential store). It is never kept by the client. */
  readonly getPassword: () => Promise<string>;
}

export interface RunQueryOptions {
  readonly sql: string;
  /** The environment row limit. One more row is requested to detect truncation. */
  readonly maxRows: number;
  /** The environment timeout. */
  readonly timeoutMs: number;
  /** Lets the caller cancel (the Stop button). */
  readonly signal?: AbortSignal;
}

export interface BipClient<T = QueryResult> {
  runQuery(options: RunQueryOptions): Promise<Result<T>>;
}

/** Turns the reply into a result. The shell gives one that works on another thread. */
export type ReplyReader<T> = (response: HttpResponse, maxRows: number, signal?: AbortSignal) => Promise<Result<T>>;

/** Thrown by a transport when the reply is larger than it accepts. */
export class ResponseTooLargeError extends Error {
  constructor() {
    super("The response is larger than the allowed size.");
  }
}
const TOO_LARGE: BipError = { kind: "too_large", message: "The result is too large for SQL Sight. Select fewer columns, or lower the row limit." };

/** Read a complete reply: the report itself, or the SOAP envelope, the report inside it, and the rows inside that. */
export function readReply(response: HttpResponse, maxRows: number): Result<QueryResult> {
  const result = readRows(response, maxRows);
  // SQL Sight's own report gives an Oracle error as a row (reportFiles.ts).
  const text = result.ok && result.value.columns.length === 1 && result.value.columns[0] === ERROR_COLUMN && result.value.rows.length === 1 ? result.value.rows[0]?.[0] : undefined;
  if (typeof text !== "string") return result;
  const found = classifyFault(text);
  if (found.kind === "database") return err(found);
  // One of SQL Sight's own messages (request.ts, reportFiles.ts).
  const own = /^\s*SQL Sight: (.+)/s.exec(text)?.[1];
  return err({ kind: "fault", message: own ?? `The database refused the query: ${text.slice(0, 400)}` });
}

function readRows(response: HttpResponse, maxRows: number): Result<QueryResult> {
  if (response.format === "report") return readReportReply({ status: response.status, text: bodyText(response), redirectPath: response.redirectPath }, maxRows);
  const soap = parseSoapResponse(response.status, bodyText(response));
  if (!soap.ok) return err(soap.error);
  const xml = decodeBase64Utf8(soap.value.reportBase64);
  if (xml === null) return err({ kind: "invalid_response", message: "The report data was not valid text." });
  return parseRowset(xml, { maxRows });
}

export function createBipClient(transport: HttpTransport, connection: BipConnection): BipClient;
export function createBipClient<T>(transport: HttpTransport, connection: BipConnection, read: ReplyReader<T>): BipClient<T>;
export function createBipClient(transport: HttpTransport, connection: BipConnection, read: ReplyReader<unknown> = (response, maxRows) => Promise.resolve(readReply(response, maxRows))): BipClient<unknown> {
  return {
    async runQuery(options: RunQueryOptions): Promise<Result<unknown>> {
      if (!Number.isSafeInteger(options.maxRows) || options.maxRows < 1) {
        return err({ kind: "config", message: "The row limit must be a whole number of at least 1." });
      }
      if (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 1 || options.timeoutMs > MAX_TIMEOUT_MS) {
        return err({ kind: "config", message: "The timeout must be between 1 millisecond and 1 hour." });
      }
      if (options.signal?.aborted === true) {
        return err({ kind: "cancelled", message: "The query was cancelled." });
      }

      const validation = validateSelectOnly(options.sql);
      if (!validation.ok) {
        return err({ kind: "validation", code: validation.code, message: validation.message, position: validation.position });
      }

      const wrongFolder = myFoldersProblem(connection.reportPath);
      if (wrongFolder !== null) return err(wrongFolder);

      const limited = applyRowLimit(options.sql, options.maxRows);

      if (connection.auth === "session") {
        const attempt = async (explain: boolean): Promise<Result<unknown>> => {
          const report = buildReportRequest(connection.tenantUrl, connection.reportPath, limited.sql, explain);
          if (!report.ok) return err(report.error);
          const answer = await send(transport, report.url, report.body, { "Content-Type": FORM_CONTENT_TYPE }, options);
          return answer.ok ? read({ ...answer.value, format: "report" }, options.maxRows, options.signal) : err(answer.error);
        };
        const first = await attempt(false);
        if (first.ok || first.error.kind !== "fault" || first.error.unexplained !== true) return first;
        // Ask once for the reason. An older report cannot give it, and then the first answer stands.
        const second = await attempt(true);
        return second.ok || second.error.kind === "database" || second.error.kind === "cancelled" ? second : first;
      }

      const endpoint = buildEndpointUrl(connection.tenantUrl);
      if (!endpoint.ok) return err(endpoint.error);

      const wrongName = userNameProblem(connection.username);
      if (wrongName !== null) return err(wrongName);

      let password: string;
      try {
        password = await connection.getPassword();
      } catch {
        return err({ kind: "auth", message: "The saved password could not be read from the credential store." });
      }

      if (connection.auth === "basic") {
        const report = buildWssRequest(connection.tenantUrl, connection.reportPath, limited.sql);
        if (!report.ok) return err(report.error);
        const answer = await send(transport, report.url, report.body, { "Content-Type": WSS_CONTENT_TYPE, Authorization: basicAuthHeader(connection.username, password) }, options);
        return answer.ok ? read(answer.value, options.maxRows, options.signal) : err(answer.error);
      }

      const request = buildRunReportRequest({
        reportPath: connection.reportPath,
        sql: limited.sql,
        username: connection.username,
        password,
      });
      if (!request.ok) return err(request.error);

      const outcome = await send(transport, endpoint.url, request.body, { "Content-Type": CONTENT_TYPE, SOAPAction: SOAP_ACTION, Authorization: basicAuthHeader(connection.username, password) }, options);
      if (!outcome.ok) return err(outcome.error);

      return read(outcome.value, options.maxRows, options.signal);
    },
  };
}

async function send(
  transport: HttpTransport,
  url: string,
  body: string,
  headers: Readonly<Record<string, string>>,
  options: RunQueryOptions,
): Promise<Result<HttpResponse>> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs);
  const onCancel = (): void => {
    controller.abort();
  };
  options.signal?.addEventListener("abort", onCancel, { once: true });

  try {
    const response = await transport.post({
      url,
      headers,
      body,
      signal: controller.signal,
    });
    if (response.body.length > MAX_RESPONSE_BYTES) {
      return err(TOO_LARGE);
    }
    return ok(response);
  } catch (error) {
    if (error instanceof ResponseTooLargeError) return err(TOO_LARGE);
    return err(classifyTransportFailure(timedOut, options.signal?.aborted === true, options.timeoutMs));
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onCancel);
  }
}


/** The thrown value is never shown: it can carry the URL or headers. */
function classifyTransportFailure(timedOut: boolean, cancelled: boolean, timeoutMs: number): BipError {
  if (timedOut) {
    return { kind: "timeout", message: `The query did not finish within ${String(Math.round(timeoutMs / 1000))} seconds.` };
  }
  if (cancelled) return { kind: "cancelled", message: "The query was cancelled." };
  return { kind: "network", message: "Cannot connect to BI Publisher. Check the tenant address and the network." };
}
