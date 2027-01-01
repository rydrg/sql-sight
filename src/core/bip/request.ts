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
/** "1" asks the report to read the rows first, so that an error in them can be named. Older reports do not have it, and ignore it. */
export const EXPLAIN_PARAMETER = "explain1";

/** A longer query goes in pieces, one in each of these. Older reports do not have them. */
export const PART_PARAMETERS = ["part1", "part2", "part3", "part4", "part5", "part6", "part7", "part8", "part9"] as const;
/** The length of a query in pieces, in UTF-16 units, which is how the database counts a CLOB. The report refuses a query of another length. */
export const LENGTH_PARAMETER = "length1";
/** Bytes of SQL in one parameter: 32,000 characters as base64, the size of the variable in the report. */
export const PART_BYTES = 24_000;
/** What a report without the pieces runs instead of a cut query, which could return the wrong rows. The column is the one for errors (reportFiles.ts). */
const TOO_LONG_FOR_REPORT = "SELECT 'SQL Sight: This report takes a query of up to 24 KB. To run a longer one, create the report again in Settings, then Environments.' AS SQLSIGHT_ERROR FROM dual";

/** The parameters that carry a query, each as base64 of whole characters. */
export function sqlParameters(sql: string): readonly (readonly [name: string, value: string])[] {
  const encoder = new TextEncoder();
  if (encoder.encode(sql).length <= PART_BYTES) return [[SQL_PARAMETER, encodeUtf8Base64(sql)]];
  const pieces: string[] = [];
  let piece = "";
  let size = 0;
  for (const character of sql) {
    const bytes = encoder.encode(character).length;
    if (size + bytes > PART_BYTES) {
      pieces.push(piece);
      piece = "";
      size = 0;
    }
    piece += character;
    size += bytes;
  }
  pieces.push(piece);
  // The validator refuses a query this long first.
  if (pieces.length > PART_PARAMETERS.length) throw new RangeError("The query has too many pieces.");
  return [[SQL_PARAMETER, encodeUtf8Base64(TOO_LONG_FOR_REPORT)], [LENGTH_PARAMETER, String(sql.length)], ...pieces.map((text, i) => [PART_PARAMETERS[i] ?? "", encodeUtf8Base64(text)] as const)];
}

/** The same parameters in a SOAP message. */
function soapParameters(sql: string): string {
  const items = sqlParameters(sql).map(([name, value]) => `<pub:item><pub:name>${name}</pub:name><pub:values><pub:item>${value}</pub:item></pub:values></pub:item>`);
  return `<pub:parameterNameValues>${items.join("")}</pub:parameterNameValues>`;
}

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

const BAD_PATH: BipError = { kind: "config", message: "The report path must start with / and be a valid BI Publisher path." };

/** Checks the BI Publisher report path. Returns an error, or null when the path is fine. */
export function validateReportPath(path: string): BipError | null {
  if (path.length === 0 || path.length > 512 || !path.startsWith("/") || !isValidXmlText(path)) return BAD_PATH;
  if (path.toLowerCase().startsWith("/shared folders/")) {
    return { kind: "config", message: "Remove /Shared Folders from the start of the report path. Example: /Custom/Folder/Report.xdo." };
  }
  return null;
}

/**
 * Each part of the path must be a plain name: "." and ".." would lead to another place, and so could a backslash.
 * Checked in the form and before a run, not when saved environments are loaded: one refused path there would make the whole list unreadable.
 */
export function pathPartProblem(path: string): BipError | null {
  return /[\\\t\r\n]/.test(path) || path.slice(1).split("/").some((part) => part === "" || part === "." || part === "..") ? BAD_PATH : null;
}

/**
 * BI Publisher shows a personal folder as "/My Folders", but its real path starts with "/~" and the user name.
 * Checked in the form and before a run, not when saved environments are loaded, so that an old entry still opens.
 */
export function myFoldersProblem(path: string): BipError | null {
  return /^\/my folders(?:\/|$)/i.test(path)
    ? { kind: "config", message: "Replace /My Folders with /~ and your user name. Example: /~first.last/Folder/Report.xdo." }
    : null;
}

/** HTTP Basic puts a ":" between the user name and the password, so a user name with one would be read wrongly. Checked in the form and before a run. */
export function userNameProblem(username: string): BipError | null {
  return username.includes(":") ? { kind: "config", message: "The user name must not contain a colon (:)." } : null;
}

export interface RunReportParams {
  readonly reportPath: string;
  readonly sql: string;
  readonly username: string;
  readonly password: string;
}

export type RequestResult =
  | { readonly ok: true; readonly body: string }
  | { readonly ok: false; readonly error: BipError };

/**
 * Build the SOAP 1.1 runReport request. The SQL travels only as base64 inside the
 * parameter value; every other value is XML-escaped. The body contains the password
 * (the service requires it), so it must never be logged.
 */
export function buildRunReportRequest(p: RunReportParams): RequestResult {
  const pathError = validateReportPath(p.reportPath) ?? pathPartProblem(p.reportPath);
  if (pathError !== null) return { ok: false, error: pathError };
  if (p.username === "" || p.password === "") {
    return { ok: false, error: { kind: "config", message: "A user name and password are required." } };
  }
  if (!isValidXmlText(p.username) || !isValidXmlText(p.password)) {
    return { ok: false, error: { kind: "config", message: "The user name or password contains a character that cannot be sent." } };
  }


  const body =
    `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:pub="${NAMESPACE}">` +
    "<soap:Body><pub:runReport><pub:reportRequest>" +
    "<pub:attributeFormat>xml</pub:attributeFormat>" +
    "<pub:byPassCache>true</pub:byPassCache><pub:flattenXML>false</pub:flattenXML>" +
    soapParameters(p.sql) +
    `<pub:reportAbsolutePath>${escapeXml(p.reportPath)}</pub:reportAbsolutePath>` +
    "<pub:sizeOfDataChunkDownload>-1</pub:sizeOfDataChunkDownload>" +
    "</pub:reportRequest>" +
    `<pub:userID>${escapeXml(p.username)}</pub:userID><pub:password>${escapeXml(p.password)}</pub:password>` +
    "</pub:runReport></soap:Body></soap:Envelope>";
  return { ok: true, body };
}

const WSS_PATH = "/xmlpserver/services/ExternalReportWSSService";
const WSS_NAMESPACE = "http://xmlns.oracle.com/oxp/service/PublicReportService";
export const WSS_CONTENT_TYPE = "application/soap+xml; charset=utf-8";

/** Basic Auth: the newer report service. The user name and password go only in the Authorization header, never in the message. */
export function buildWssRequest(tenantUrl: string, reportPath: string, sql: string): { readonly ok: true; readonly url: string; readonly body: string } | { readonly ok: false; readonly error: BipError } {
  const endpoint = buildEndpointUrl(tenantUrl);
  if (!endpoint.ok) return endpoint;
  const pathError = validateReportPath(reportPath) ?? pathPartProblem(reportPath);
  if (pathError !== null) return { ok: false, error: pathError };
  const body =
    `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:pub="${WSS_NAMESPACE}"><soap:Header/><soap:Body><pub:runReport><pub:reportRequest>` +
    "<pub:attributeFormat>xml</pub:attributeFormat><pub:byPassCache>true</pub:byPassCache>" +
    soapParameters(sql) +
    `<pub:reportAbsolutePath>${escapeXml(reportPath)}</pub:reportAbsolutePath><pub:sizeOfDataChunkDownload>-1</pub:sizeOfDataChunkDownload>` +
    "</pub:reportRequest></pub:runReport></soap:Body></soap:Envelope>";
  return { ok: true, url: `${new URL(endpoint.url).origin}${WSS_PATH}`, body };
}

/** HTTP Basic header value. Built per call; never stored or logged. */
export function basicAuthHeader(username: string, password: string): string {
  return `Basic ${encodeUtf8Base64(`${username}:${password}`)}`;
}
