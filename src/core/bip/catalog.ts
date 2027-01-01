/**
 * Requests that add one object to the BI Publisher catalog, and what the replies mean.
 *
 * With a user name and password this is CatalogService, which Oracle documents. With browser sign-in it is
 * the address that BI Publisher's own catalog page uses for Upload; Oracle does not document it, so every
 * reply is checked and the report is always run once afterwards. Only SQL Sight's own two objects are
 * ever replaced (publish.ts).
 */

import { err, ok } from "./errors";
import type { BipError, Result } from "./errors";
import { SIGN_IN_EXPIRED, signInEnded } from "./reportAddress";
import type { ReportReply } from "./reportAddress";
import { escapeXml, isValidXmlText } from "./request";
import { classifyFault } from "./soapResponse";
import { readXml } from "./xmlSafe";

export const CATALOG_SERVICE = "/xmlpserver/services/v2/CatalogService";
export const CATALOG_PAGE = "/xmlpserver/servlet/catalog";
const UPLOAD_PAGE = "/xmlpserver/servlet/res";

export type ObjectKind = "xdm" | "xdo";

/** The folder that SQL Sight creates, in My Folders or under /Custom. */
export const FOLDER_NAME = "SQL Sight";

/**
 * Is this one personal folder, such as "/~first.last", and nothing above or below it? The name comes from the tenant or
 * from the person. A "/", "..", or an encoded one would make SQL Sight write outside its own folder.
 */
export function isPersonalFolder(path: string): boolean {
  return /^\/~[^/\\%\t\r\n]+$/.test(path) && !/^\/~\.{1,2}$/.test(path) && isValidXmlText(path);
}

const NOT_CREATED: BipError = { kind: "fault", message: `BI Publisher did not accept the report. You need permission to create data models and reports there (usually the BI Author role). If you have it, create a folder named ${FOLDER_NAME} there in BI Publisher, then try again.` };
/** CatalogService never overwrites. The caller then deletes the old object first. */
const EXISTS = "The object exists already.";

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export type CatalogOperation = "uploadObject" | "createFolder" | "deleteObject";

/** A CatalogService message. It holds the password, so it must never be logged. */
function catalogMessage(operation: CatalogOperation, fields: readonly (readonly [name: string, value: string])[], username: string, password: string): string {
  const all = [...fields, ["userID", username], ["password", password]] as const;
  return (
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:v2="http://xmlns.oracle.com/oxp/service/v2"><soapenv:Header/>' +
    `<soapenv:Body><v2:${operation}>${all.map(([name, value]) => `<v2:${name}>${escapeXml(value)}</v2:${name}>`).join("")}</v2:${operation}></soapenv:Body></soapenv:Envelope>`
  );
}

export function uploadMessage(path: string, kind: ObjectKind, file: Uint8Array, username: string, password: string): string {
  return catalogMessage("uploadObject", [["reportObjectAbsolutePathURL", path], ["objectType", `${kind}z`], ["objectZippedData", toBase64(file)]], username, password);
}

export function createFolderMessage(folder: string, username: string, password: string): string {
  return catalogMessage("createFolder", [["folderAbsolutePath", folder]], username, password);
}

/** The service's WSDL names the path "objectAbsolutePath". Oracle's guide has another name, which the service refuses. */
export function deleteMessage(path: string, username: string, password: string): string {
  return catalogMessage("deleteObject", [["objectAbsolutePath", path]], username, password);
}

export const isExistsError = (error: BipError): boolean => error.message === EXISTS;

function meaningOf(text: string): BipError {
  if (/already exist/i.test(text)) return { kind: "fault", message: EXISTS };
  const found = classifyFault(text);
  return found.kind === "auth" ? found : NOT_CREATED;
}

/** What CatalogService answered. */
export function readCatalogReply(operation: CatalogOperation, status: number, body: string): Result<null> {
  const seen = { answer: false, fault: false, text: "" };
  const outcome = readXml(body, { onOpen: (name) => { if (name === "Fault") seen.fault = true; if (name === `${operation}Response`) seen.answer = true; }, onText: (t) => { if (seen.fault) seen.text += `${t}\n`; }, onClose: () => undefined }, () => false);
  if (seen.fault) return err(meaningOf(seen.text));
  if (status === 401) return err({ kind: "auth", message: "BI Publisher rejected the user name or password." });
  return outcome.ok && status === 200 && seen.answer ? ok(null) : err(NOT_CREATED);
}

export interface CatalogPage {
  /** BI Publisher's own code against forged requests. It must come back with an upload. Never logged. */
  readonly token: string;
  /** The person's My Folders as the page writes it, for example "/~first.last". */
  readonly home: string | null;
}

/** Find the upload code and the personal folder in BI Publisher's catalog page. */
export function readCatalogPage(html: string): CatalogPage | null {
  const tag = (html.match(/<input\b[^>]*>/gi) ?? []).find((t) => /\b(?:id|name)\s*=\s*["']_sTkn["']/i.test(t));
  const token = /\bvalue\s*=\s*["']([^"']+)["']/i.exec(tag ?? "")?.[1] ?? /_sTkn=([A-Za-z0-9]+)/.exec(html)?.[1];
  if (token === undefined || token.length > 500) return null;
  const home = /\bvalue\s*=\s*["'](\/~[^"'/<>]+)["']/i.exec(html)?.[1] ?? /\buserHomeDir\s*=\s*["'](\/~[^"'/<>]+)["']/.exec(html)?.[1];
  return { token, home: home ?? null };
}

export interface UploadForm {
  /** Path and query of the address. */
  readonly address: string;
  readonly contentType: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

/** The form that BI Publisher's catalog page sends for Upload. */
export function uploadForm(token: string, folder: string, fileName: string, file: Uint8Array, boundary: string): UploadForm {
  // A quote or a line break in a value could start another part of the form.
  const safe = (text: string): string => text.replace(/["\r\n]/g, "_");
  const field = (name: string, value: string): string => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${safe(value)}\r\n`;
  const encoder = new TextEncoder();
  const head = encoder.encode(
    field("overwrite", "y") + field("f", folder) + field("dest", "") +
      `--${boundary}\r\nContent-Disposition: form-data; name="xdoFileName"; filename="${safe(fileName)}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
  );
  const tail = encoder.encode(`\r\n--${boundary}--\r\n`);
  const bytes = new Uint8Array(head.length + file.length + tail.length);
  bytes.set(head, 0);
  bytes.set(file, head.length);
  bytes.set(tail, head.length + file.length);
  return { address: `${UPLOAD_PAGE}?cmd=upCatalogObject&_sTkn=${encodeURIComponent(token)}`, contentType: `multipart/form-data; boundary=${boundary}`, bytes };
}

/** What the catalog page's Upload answered. BI Publisher can refuse an object with status 200. */
export function readUploadFormReply(reply: ReportReply): Result<null> {
  // A login page can come with status 200, and is not a success.
  if (signInEnded(reply)) return err({ kind: "auth", message: SIGN_IN_EXPIRED });
  const refused = /<error\b[^>]*>([\s\S]*?)<\/error>/i.exec(reply.text)?.[1];
  if (refused !== undefined) return err(meaningOf(refused));
  return reply.status === 200 ? ok(null) : err(NOT_CREATED);
}
