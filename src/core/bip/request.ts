/**
 * Builds the pieces of the report request: the endpoint address, the SOAP body
 * and the login header. The SQL goes in only as base64 and every other value is
 * XML-escaped, so no value can change the shape of the message.
 */

import { encodeUtf8Base64 } from "../util/base64";
import type { BipError } from "./errors";

const SERVICE_PATH = "/xmlpserver/services/PublicReportService_v11";
const NAMESPACE = "http://xmlns.oracle.com/oxp/service/v11/PublicReportService";

export const SOAP_ACTION = '""';
export const CONTENT_TYPE = "text/xml; charset=utf-8";
/** Name of the single text parameter of the proxy report. */
export const SQL_PARAMETER = "query1";

/** Characters allowed in XML 1.0 text. Anything else cannot be sent safely. */
const XML_TEXT = /^[\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]*$/u;

/** Escape text for use inside an XML element. Used for every value except the base64 SQL. */
export function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** True when every character is allowed in XML 1.0. Values with other characters are refused rather than altered. */
export function isValidXmlText(text: string): boolean {
  return XML_TEXT.test(text);
}

export type EndpointResult =
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly error: BipError };

/** Build the report service URL from the tenant URL. Only https is accepted (TLS is always on). */
export function buildEndpointUrl(tenantUrl: string): EndpointResult {
  let parsed: URL;
  try {
    parsed = new URL(tenantUrl);
  } catch {
    return { ok: false, error: { kind: "config", message: "The tenant address is not correct. Example: https://your-tenant.example.com." } };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: { kind: "config", message: "The tenant address must start with https://." } };
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return { ok: false, error: { kind: "config", message: "The tenant address must not contain a user name or password." } };
  }
  return { ok: true, url: `${parsed.origin}${SERVICE_PATH}` };
}

/** Checks the BI Publisher report path. Returns an error, or null when the path is fine. */
export function validateReportPath(path: string): BipError | null {
  if (path.length === 0 || path.length > 512 || !path.startsWith("/") || !isValidXmlText(path)) {
    return { kind: "config", message: "The report path must start with / and be a valid BI Publisher path." };
  }
  if (path.toLowerCase().startsWith("/shared folders/")) {
    return { kind: "config", message: "Remove /Shared Folders from the start of the report path. Example: /Custom/Folder/Report.xdo." };
  }
  return null;
}

export interface RunReportParams {
  readonly reportPath: string;
  readonly sql: string;
  readonly username: string;
  readonly password: string;
  /**
   * Browser sign-in: the session cookies authenticate the call, so no password goes in the message. The service still
   * refuses an empty user ID ("due to empty userID") and an empty password ("Password is null or empty"), so placeholders are sent;
   * the signed-in session, not this name, decides who is running the report.
   */
  readonly sessionAuth?: boolean;
}

/** Sent as the user ID with a browser sign-in when the environment has no user name. */
export const SESSION_USER_ID = "sso";
/** Sent as the password with a browser sign-in: the service refuses an empty one, and it is not a real password. */
export const SESSION_PASSWORD = "sso";

export type RequestResult =
  | { readonly ok: true; readonly body: string }
  | { readonly ok: false; readonly error: BipError };

/**
 * Build the SOAP 1.1 runReport request. The SQL travels only as base64 inside the
 * parameter value; every other value is XML-escaped. The body contains the password
 * (the service requires it), so it must never be logged.
 */
export function buildRunReportRequest(p: RunReportParams): RequestResult {
  const pathError = validateReportPath(p.reportPath);
  if (pathError !== null) return { ok: false, error: pathError };
  const session = p.sessionAuth === true;
  if (!session) {
    if (p.username === "" || p.password === "") {
      return { ok: false, error: { kind: "config", message: "A user name and password are required." } };
    }
    if (!isValidXmlText(p.username) || !isValidXmlText(p.password)) {
      return { ok: false, error: { kind: "config", message: "The user name or password contains a character that cannot be sent." } };
    }
  }

  const sqlBase64 = encodeUtf8Base64(p.sql);
  const body =
    `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:pub="${NAMESPACE}">` +
    "<soap:Body><pub:runReport><pub:reportRequest>" +
    "<pub:attributeFormat>xml</pub:attributeFormat>" +
    "<pub:byPassCache>true</pub:byPassCache><pub:flattenXML>false</pub:flattenXML>" +
    `<pub:parameterNameValues><pub:item><pub:name>${SQL_PARAMETER}</pub:name>` +
    `<pub:values><pub:item>${sqlBase64}</pub:item></pub:values></pub:item></pub:parameterNameValues>` +
    `<pub:reportAbsolutePath>${escapeXml(p.reportPath)}</pub:reportAbsolutePath>` +
    "<pub:sizeOfDataChunkDownload>-1</pub:sizeOfDataChunkDownload>" +
    "</pub:reportRequest>" +
    (session
      ? `<pub:userID>${escapeXml(p.username.trim() === "" ? SESSION_USER_ID : p.username)}</pub:userID><pub:password>${SESSION_PASSWORD}</pub:password>`
      : `<pub:userID>${escapeXml(p.username)}</pub:userID><pub:password>${escapeXml(p.password)}</pub:password>`) +
    "</pub:runReport></soap:Body></soap:Envelope>";
  return { ok: true, body };
}

/** HTTP Basic header value. Built per call; never stored or logged. */
export function basicAuthHeader(username: string, password: string): string {
  return `Basic ${encodeUtf8Base64(`${username}:${password}`)}`;
}
