/**
 * Create SQL Sight's data model and report in BI Publisher, when the person asks for it.
 * Both go into a folder named "SQL Sight", in My Folders or under /Custom. The data model and the report
 * are uploaded, over the old ones if they exist, and the report is run once as proof. Nothing else in the
 * catalog is changed.
 */

import { CATALOG_PAGE, CATALOG_SERVICE, createFolderMessage, deleteMessage, FOLDER_NAME, isExistsError, isPersonalFolder, readCatalogPage, readCatalogReply, readUploadFormReply, uploadForm, uploadMessage } from "./catalog";
import type { CatalogOperation, CatalogPage, ObjectKind } from "./catalog";
import { bodyText, createBipClient } from "./client";
import type { BipConnection, HttpRequest, HttpResponse, HttpTransport } from "./client";
import { err, ok } from "./errors";
import type { BipError, Result } from "./errors";
import { SIGN_IN_EXPIRED } from "./reportAddress";
import { DATA_MODEL_NAME, dataModelFile, REPORT_NAME, reportFile } from "./reportFiles";
import { buildEndpointUrl, CONTENT_TYPE, SOAP_ACTION, userNameProblem } from "./request";

export type PublishPlace = "my_folders" | "custom";

export const CUSTOM_FOLDER = `/Custom/${FOLDER_NAME}`;

export interface Published {
  readonly reportPath: string;
}

const STOPPED: BipError = { kind: "cancelled", message: "SQL Sight stopped. Look in BI Publisher to see if the report was created." };
const STEP_MS = 60_000;
/** BI Publisher can say for some seconds after a delete that the object still exists. These are the waits before each new try. */
const DELETE_WAITS_MS = [1_000, 2_000, 3_000, 4_000, 5_000, 5_000] as const;

/** Wait, or stop at once when the person cancels. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}
const TEST_SQL = "SELECT 1 AS sqlsight_test FROM dual";


export async function publishReport(transport: HttpTransport, connection: Omit<BipConnection, "reportPath">, place: PublishPlace, signal: AbortSignal, wait = pause): Promise<Result<Published>> {
  const endpoint = buildEndpointUrl(connection.tenantUrl);
  if (!endpoint.ok) return err(endpoint.error);
  const origin = new URL(endpoint.url).origin;
  const session = connection.auth === "session";
  // Before anything is written: the test run at the end could not work.
  const wrongName = session ? null : userNameProblem(connection.username);
  if (wrongName !== null) return err(wrongName);

  const send = async (request: Omit<HttpRequest, "signal" | "url"> & { readonly address: string }): Promise<Result<HttpResponse>> => {
    const { address, ...rest } = request;
    const limit = AbortSignal.timeout(STEP_MS);
    try {
      return ok(await transport.post({ ...rest, url: `${origin}${address}`, signal: AbortSignal.any([signal, limit]) }));
    } catch {
      if (signal.aborted) return err(STOPPED);
      if (limit.aborted) return err({ kind: "timeout", message: "BI Publisher did not answer in time. Look there to see if the report was created." });
      return err({ kind: "network", message: "Cannot connect to BI Publisher. Check the tenant address and the network." });
    }
  };

  let page: CatalogPage | null = null;
  if (session) {
    const reply = await send({ method: "GET", address: CATALOG_PAGE, headers: {}, body: "" });
    if (!reply.ok) return err(reply.error);
    if (reply.value.status === 401 || (reply.value.status >= 300 && reply.value.status < 400)) return err({ kind: "auth", message: SIGN_IN_EXPIRED });
    page = readCatalogPage(bodyText(reply.value));
    if (page === null) return err({ kind: "fault", message: "SQL Sight could not open the BI Publisher catalog with this sign-in. Create the report by hand: see Help, then BI Publisher Setup." });
  }

  const username = connection.username.trim();
  const personal = session ? decoded(page?.home ?? null) : `/~${username}`;
  // Checked after decoding, because "%2F" becomes a "/".
  const home = personal !== null && isPersonalFolder(personal) ? personal : null;
  if (place === "my_folders" && home === null) return err({ kind: "config", message: "SQL Sight could not find your My Folders in BI Publisher. Choose Custom instead." });
  const folder = place === "custom" ? CUSTOM_FOLDER : `${home ?? ""}/${FOLDER_NAME}`;

  const reportPath = `${folder}/${REPORT_NAME}.xdo`;
  const dataModelPath = `${folder}/${DATA_MODEL_NAME}.xdm`;
  const client = createBipClient(transport, { ...connection, reportPath });

  /** One CatalogService call with the user name and password. */
  const callCatalog = async (operation: CatalogOperation, message: (password: string) => string): Promise<Result<null>> => {
    let password: string;
    try {
      password = await connection.getPassword();
    } catch {
      return err({ kind: "auth", message: "The saved password could not be read from the credential store." });
    }
    const reply = await send({ address: CATALOG_SERVICE, headers: { "Content-Type": CONTENT_TYPE, SOAPAction: SOAP_ACTION }, body: message(password) });
    return reply.ok ? readCatalogReply(operation, reply.value.status, bodyText(reply.value)) : err(reply.error);
  };

  const upload = async (kind: ObjectKind, name: string, path: string, file: Uint8Array): Promise<Result<null>> => {
    if (page !== null) {
      // My Folders goes back exactly as the page wrote it.
      const target = place === "my_folders" ? `${page.home ?? ""}/${FOLDER_NAME}` : folder;
      const form = uploadForm(page.token, target, `${name}.${kind}z`, file, `sqlsight-${crypto.randomUUID()}`);
      const reply = await send({ address: form.address, headers: { "Content-Type": form.contentType }, body: "", bytes: form.bytes });
      return reply.ok ? readUploadFormReply({ status: reply.value.status, text: bodyText(reply.value), redirectPath: reply.value.redirectPath }) : err(reply.error);
    }
    const add = () => callCatalog("uploadObject", (password) => uploadMessage(path, kind, file, connection.username, password));
    const first = await add();
    if (first.ok || !isExistsError(first.error)) return first;
    // CatalogService does not overwrite, so the old object goes first. `path` is always one of SQL Sight's own two.
    const removed = await callCatalog("deleteObject", (password) => deleteMessage(path, connection.username, password));
    const notReplaced = `SQL Sight could not replace ${name} in BI Publisher. Delete ${path} there, then try again.`;
    if (!removed.ok) return err({ ...removed.error, message: notReplaced });
    let second = await add();
    for (const ms of DELETE_WAITS_MS) {
      if (second.ok || !isExistsError(second.error)) break;
      await wait(ms, signal);
      // After Cancel the password is not read again, and nothing is sent.
      second = signal.aborted ? err(STOPPED) : await add();
    }
    if (!second.ok && isExistsError(second.error)) return err({ kind: "fault", message: `BI Publisher has not finished deleting the old ${name}. Wait a minute, then try again. If it is still at ${path}, delete it there first.` });
    return second.ok ? second : err({ ...second.error, message: `The old ${name} was deleted, but the new one was not added. Try again. ${second.error.message}` });
  };

  if (!session) {
    const made = await callCatalog("createFolder", (password) => createFolderMessage(folder, connection.username, password));
    // The folder may be there already, and the answer for that is not documented. The upload shows if the folder is good.
    if (!made.ok && made.error.kind !== "fault") return err(made.error);
  }

  const model = await upload("xdm", DATA_MODEL_NAME, dataModelPath, dataModelFile());
  if (!model.ok) return err(model.error);
  const report = await upload("xdo", REPORT_NAME, reportPath, reportFile(dataModelPath));
  if (!report.ok) return err({ ...report.error, message: `${report.error.message} The data model ${DATA_MODEL_NAME} was already added, and is still in the folder.` });

  const after = await client.runQuery({ sql: TEST_SQL, maxRows: 1, timeoutMs: STEP_MS, signal });
  if (after.ok) return ok({ reportPath });
  return err({ ...after.error, message: `SQL Sight uploaded ${DATA_MODEL_NAME} and ${REPORT_NAME}, but the report does not run: ${after.error.message}` });
}

function decoded(path: string | null): string | null {
  try {
    return path === null ? null : decodeURIComponent(path);
  } catch {
    return null;
  }
}
