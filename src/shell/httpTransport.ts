/**
 * HTTP transport adapter (shell layer). Implements the core's HttpTransport over
 * a fetch function that the shell supplies (Node's fetch, or Electron's net.fetch
 * so that the operating system's proxy and certificate settings apply).
 *
 * Rules: TLS validation is never changed here; only https is allowed (the tests
 * may also use http to the local machine); redirects are never followed (a redirect could carry the
 * Authorization header to another host); the response is read with a size cap.
 * Errors carry no URL, header or body text.
 */

import { MAX_RESPONSE_BYTES, bodyText, ResponseTooLargeError } from "../core/bip/client";
import { oracleCodes } from "../core/bip/oracleError";
import { addressShape, describeError, NO_DIAGNOSTICS } from "../core/diagnostics/log";
import type { DiagnosticSink } from "../core/diagnostics/log";
import type { HttpRequest, HttpResponse, HttpTransport } from "../core/bip/client";
import type { TrackedRequest } from "./redirectWatch";

export type FetchFunction = (url: string, init: RequestInit) => Promise<Response>;

export interface HttpTransportOptions {
  readonly fetchImpl?: FetchFunction;
  /** Send cookies and keep the ones that come back. Only for the browser sign-in session; the default sends none. */
  readonly credentials?: "include" | "omit";
  /** Only for tests: also allow http to the local machine. The app never sets this. */
  readonly allowLoopbackHttp?: boolean;
  /** Largest response body accepted, in bytes. */
  readonly maxBytes?: number;
  /** Where to record how each request went. It receives the host, path (no query), status and error codes, never headers or bodies. */
  readonly diagnostics?: DiagnosticSink;
  /** Follows one request, to say where its redirect pointed. Electron refuses a redirect by throwing, which hides the target. */
  readonly trackRequest?: () => TrackedRequest;
  /** Which page on the same server may be read after a redirect, by its path. Default: none. It is read with GET, so the request's body is not sent again. */
  readonly readRedirectPage?: (path: string) => boolean;
  /** Says which transport this is in the log, for example "password" or "browser". */
  readonly label?: string;
}

/** What kind of page came back, and for a web page its title (a login page says so). Nothing else of the body is kept. */
function describeBody(response: HttpResponse): { readonly bodyKind: string; readonly pageTitle: string; readonly oracleCodes: string } {
  const body = bodyText(response, 4000);
  const start = body.trimStart();
  if (/^<(?:!doctype\s+html|html)\b/i.test(start)) {
    const title = /<title[^>]*>([^<]{0,120})<\/title>/i.exec(body);
    const codes = oracleCodes(bodyText(response, MAX_PAGE_BYTES));
    return { bodyKind: "html", pageTitle: title?.[1]?.trim() ?? "-", oracleCodes: codes.length === 0 ? "-" : codes.slice(0, 5).join(" ") };
  }
  if (start.startsWith("<")) {
    // Only the ORA codes of an error reply. The error text itself can quote a value from a row.
    const codes = response.status >= 400 ? oracleCodes(body) : [];
    return { bodyKind: "xml", pageTitle: "-", oracleCodes: codes.length === 0 ? "-" : codes.slice(0, 5).join(" ") };
  }
  return { bodyKind: start === "" ? "empty" : "text", pageTitle: "-", oracleCodes: "-" };
}

/** The path a redirect pointed to, when it stayed on the same server. */
function redirectPathOf(target: string | undefined, from: string): { readonly redirectPath?: string } {
  if (target === undefined) return {};
  try {
    const to = new URL(target, from);
    return to.origin === new URL(from).origin ? { redirectPath: to.pathname } : {};
  } catch {
    return {};
  }
}

const MAX_PAGE_BYTES = 1024 * 1024;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function isAllowedUrl(raw: string, loopbackHttp: boolean): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.username !== "" || url.password !== "") return false;
  if (url.protocol === "https:") return true;
  return loopbackHttp && url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const length = Number(response.headers.get("content-length"));
  if (Number.isFinite(length) && length > maxBytes) {
    await response.body?.cancel();
    throw new ResponseTooLargeError();
  }
  const reader = response.body?.getReader();
  if (reader === undefined) return new Uint8Array(0);
  const pieces: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new ResponseTooLargeError();
    }
    pieces.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const piece of pieces) {
    all.set(piece, at);
    at += piece.byteLength;
  }
  return all;
}

export function createHttpTransport(options: HttpTransportOptions = {}): HttpTransport {
  const fetchImpl: FetchFunction = options.fetchImpl ?? ((url, init) => fetch(url, init));
  const maxBytes = options.maxBytes ?? MAX_RESPONSE_BYTES;
  const log = options.diagnostics ?? NO_DIAGNOSTICS;
  const label = options.label ?? "default";
  /** The text of a page that explains a failure. Empty when it cannot be read: the failure itself is known already. */
  const readPage = async (url: string, signal: AbortSignal): Promise<string> => {
    try {
      const response = await fetchImpl(url, { method: "GET", redirect: "manual", signal, cache: "no-store", credentials: options.credentials ?? "omit" });
      const body = await readCapped(response, MAX_PAGE_BYTES);
      log("http.error-page", { transport: label, status: response.status, bytes: body.length, ...describeBody({ status: response.status, body }) });
      return bodyText({ status: response.status, body });
    } catch (error) {
      if (signal.aborted) throw error;
      log("http.error", { transport: label, stage: "error-page", ...describeError(error) });
      return "";
    }
  };
  /** The answer for a redirect. It is never followed; only a page that `readRedirectPage` allows is read, to find out what it says. */
  const answerRedirect = async (status: number, target: string | undefined, request: HttpRequest, started: number): Promise<HttpResponse> => {
    log("http.redirect", { transport: label, note: "the server answered with a redirect, which is never followed", target: target === undefined ? "-" : addressShape(target), ms: Date.now() - started });
    const redirect = redirectPathOf(target, request.url);
    const page = target !== undefined && redirect.redirectPath !== undefined && options.readRedirectPage?.(redirect.redirectPath) === true ? await readPage(new URL(target, request.url).href, request.signal) : "";
    return { status, body: page, ...redirect };
  };
  return {
    async post(request: HttpRequest): Promise<HttpResponse> {
      if (!isAllowedUrl(request.url, options.allowLoopbackHttp === true)) {
        log("http.refused", { transport: label, reason: "address is not allowed", address: addressShape(request.url) });
        throw new Error("The address is not allowed.");
      }
      const started = Date.now();
      log("http.request", { transport: label, address: addressShape(request.url), cookies: options.credentials === "include", authorization: "Authorization" in request.headers });
      let response: Response;
      const tracked = options.trackRequest?.();
      try {
        response = await fetchImpl(request.url, {
          method: request.method ?? "POST",
          headers: { ...request.headers, ...tracked?.headers },
          ...(request.method === "GET" ? {} : { body: request.bytes ?? request.body }),
          redirect: "manual",
          signal: request.signal,
          cache: "no-store",
          credentials: options.credentials ?? "omit",
        });
      } catch (error) {
        // Electron refuses a redirect it was told not to follow by throwing, instead of returning the 3xx answer.
        // Report it as the redirect it was (nothing was followed), so callers can tell it from a network failure.
        if (error instanceof Error && /redirect was cancelled/i.test(error.message)) return await answerRedirect(302, tracked?.target(), request, started);
        log("http.error", { transport: label, stage: "send", ms: Date.now() - started, ...describeError(error) });
        throw error;
      } finally {
        tracked?.done();
      }
      // The same redirect, when the 3xx answer itself comes back. Node does this, and a later Electron may.
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        const location = response.headers.get("location") ?? undefined;
        const target = tracked?.target() ?? (location !== undefined && URL.canParse(location, request.url) ? new URL(location, request.url).href : undefined);
        return answerRedirect(response.status, target, request, started);
      }
      let body: Uint8Array<ArrayBuffer>;
      try {
        body = await readCapped(response, maxBytes);
      } catch (error) {
        log("http.error", { transport: label, stage: "read", status: response.status, ms: Date.now() - started, ...describeError(error) });
        throw error;
      }
      log("http.response", { transport: label, status: response.status, bytes: body.length, ms: Date.now() - started, ...describeBody({ status: response.status, body }) });
      return { status: response.status, body };
    },
  };
}
