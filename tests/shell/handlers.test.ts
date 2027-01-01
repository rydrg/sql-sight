import type { CloseAnswer } from "../../src/core/ipc/contracts";
import { encodeText } from "../../src/core/text/encoding";
import { directWork, unpackResult } from "../../src/core/results/resultWork";
import { buildQuestion } from "../../src/core/assistant/assistant";
import type { DiagnosticSink } from "../../src/core/diagnostics/log";
import type { MetadataProgress } from "../../src/core/ipc/contracts";
import { createAssistantStore } from "../../src/shell/assistantStore";
import { createThemeStore } from "../../src/shell/themeStore";
import { createPreferencesStore } from "../../src/shell/preferencesStore";
import { DEFAULT_PREFERENCES } from "../../src/core/preferences/preferences";
import type { Preferences } from "../../src/core/preferences/preferences";
import { createMetadataStore } from "../../src/shell/metadataStore";
import { createSsoSessions } from "../../src/shell/ssoSessions";
import type { SignInOutcome } from "../../src/shell/ssoSessions";
import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it, vi } from "vitest";
import type { HttpRequest, HttpResponse, HttpTransport } from "../../src/core/bip/client";
import type { Environment } from "../../src/core/environments/environment";
import { DEFAULT_APPLICATIONS } from "../../src/core/metadata/names";
import { createHistoryService, type HistorySettings } from "../../src/core/history/history";
import { decodeBase64Utf8, encodeUtf8Base64 } from "../../src/core/util/base64";
import { createHandlers, type HandlerDeps, type SaveDialogOptions } from "../../src/shell/handlers";
import { EMPTY_WORKSPACE } from "../../src/core/workspace/workspace";
import { createAutosaveStore } from "../../src/shell/autosaveStore";
import { createSessionStore } from "../../src/shell/sessionStore";
import { createFakeWorkspace } from "../helpers/fakeWorkspace";
import { createMemoryHistoryStore } from "../helpers/memoryHistory";
import { MemoryFs } from "../helpers/memoryFs";

const PASSWORD = "S3cret-Test-Value";
const env = (over: Partial<Environment> = {}): Environment => ({
  id: "env-dev",
  name: "Dev",
  type: "dev",
  tenantUrl: "https://tenant.example.com",
  reportPath: "/Custom/Test/Report.xdo",
  username: "test.user",
  authMode: "password" as const,
  ...over,
});
/** The text of a written file, with its byte-order mark. */
const textOf = (data: string | Uint8Array | undefined): string => (data instanceof Uint8Array ? new TextDecoder("utf-8", { ignoreBOM: true }).decode(data) : (data ?? ""));
const envelope = (xml: string): string =>
  `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body><r:runReportResponse xmlns:r="x"><r:runReportReturn><r:reportBytes>${encodeUtf8Base64(xml)}</r:reportBytes></r:runReportReturn></r:runReportResponse></soapenv:Body></soapenv:Envelope>`;
const ROWS = "<ROWSET><QUERY1>q</QUERY1><ROW><A>1</A><B>x</B></ROW><ROW><A>2</A><B>y</B></ROW></ROWSET>";

function setup(opts: { files?: MemoryFs; environment?: Environment; respond?: (r: HttpRequest) => Promise<HttpResponse>; password?: string | null; chosenPath?: string | null; openPath?: string | null; folderPath?: string | null; pinned?: readonly string[]; historyBroken?: boolean; settingsSaveFails?: boolean; clipboardFails?: boolean; openFails?: boolean; releases?: { status: number; text: string } | "throws"; appVersion?: string; writerFails?: boolean; signInOutcome?: SignInOutcome; ssoRespond?: (r: HttpRequest) => Promise<HttpResponse>; progress?: (p: MetadataProgress) => void; diagnostics?: DiagnosticSink } = {}) {
  const environment = opts.environment ?? env();
  const requests: HttpRequest[] = [];
  const respond = opts.respond ?? (() => Promise.resolve({ status: 200, body: envelope(ROWS) }));
  const transport: HttpTransport = {
    post: (r) => {
      requests.push(r);
      return respond(r);
    },
  };
  const ssoRequests: HttpRequest[] = [];
  const windows: { partition: string; tenantUrl: string }[] = [];
  const cleared: string[] = [];
  let partitions = 0;
  const sso = createSsoSessions({
    openWindow: (target, partition) => {
      windows.push({ partition, tenantUrl: target.tenantUrl });
      return Promise.resolve(opts.signInOutcome ?? { ok: true });
    },
    makeTransport: () => ({
      post: (r) => {
        ssoRequests.push(r);
        return (opts.ssoRespond ?? (() => Promise.resolve({ status: 200, body: ROWS })))(r);
      },
    }),
    clearPartition: (p) => {
      cleared.push(p);
      return Promise.resolve();
    },
    newPartition: () => `sso-${String((partitions += 1))}`,
  });
  const files = opts.files ?? new MemoryFs();
  const store = createMemoryHistoryStore();
  const history = createHistoryService(store, { nowIso: () => "2026-12-15T10:00:00.000Z" });
  if (opts.historyBroken === true) {
    history.record = () => {
      throw new Error("database is locked");
    };
  }
  const written: { path: string; data: string | Uint8Array }[] = [];
  const dialogCalls: SaveDialogOptions[] = [];
  let n = 0;
  // Files can be read and saved in C:\q (pinned) unless a test says otherwise.
  const settingsWrites = { now: false };
  const workspace = createFakeWorkspace({ ...EMPTY_WORKSPACE, pinnedFolders: opts.pinned ?? ["C:\\q"] }, settingsWrites);
  const closeAnswers: CloseAnswer[] = [];
  const watched: string[] = [];
  const savedSettings: HistorySettings[] = [];
  const opened: string[] = [];
  const fetched: string[] = [];
  const openedFolders: string[] = [];
  const savedPrefs: Preferences[] = [];
  const copied: string[] = [];
  const assistantStore = createAssistantStore(files, "C:\\data");
  const deps: HandlerDeps = {
    // Environment editing has its own tests (environmentHandlers.test.ts); here the list is fixed.
    environments: {
      list: () => [environment],
      get: (id) => (id === environment.id ? environment : undefined),
      save: () => Promise.reject(new Error("not used here")),
      remove: () => Promise.reject(new Error("not used here")),
      removeAll: () => Promise.reject(new Error("not used here")),
    },
    credentials: {
      getPassword: () => Promise.resolve(opts.password === undefined ? PASSWORD : opts.password),
      setPassword: () => Promise.reject(new Error("not used here")),
      deletePassword: () => Promise.reject(new Error("not used here")),
      listIds: () => Promise.reject(new Error("not used here")),
    },
    transport,
    work: directWork,
    sso,
    history,
    metadata: createMetadataStore(files, "C:\\data"),
    assistant: assistantStore,
    preferences: createPreferencesStore(files, "C:\\data"),
    themes: createThemeStore(files, "C:\\data"),
    openFolder: (path) => { openedFolders.push(path); return Promise.resolve(); },
    storage: { data: "C:\\data", autosave: "C:\\data\\autosave", metadata: "C:\\data\\metadata", history: "C:\\data\\history.db", logs: "C:\\data\\logs", themes: "C:\\data\\config\\themes" },
    onPreferencesSaved: (saved) => { savedPrefs.push(saved); },
    closeWindow: () => undefined,
    setWindowColours: () => undefined,
    updates: {
      currentVersion: opts.appVersion ?? "0.3.6-pre.6",
      fetchReleases: (url) => {
        fetched.push(url);
        if (opts.releases === "throws") return Promise.reject(new Error("ENOTFOUND api.github.com"));
        return Promise.resolve(opts.releases ?? { status: 200, text: "[]" });
      },
    },
    openExternal: (url) => { if (opts.openFails === true) return Promise.reject(new Error("EACCES: no browser")); opened.push(url); return Promise.resolve(); },
    clipboard: { readText: () => (opts.clipboardFails === true ? Promise.reject(new Error("clipboard busy")) : Promise.resolve("A1\nB2")), writeText: (text) => { if (opts.clipboardFails === true) return Promise.reject(new Error("clipboard busy")); copied.push(text); return Promise.resolve(); } },
    historySettings: { save: (s) => { savedSettings.push(s); return Promise.resolve(opts.settingsSaveFails !== true); } },
    files,
    exportWriter: {
      write: (path, data) => {
        if (opts.writerFails === true) return Promise.reject(new Error("EACCES: C:\\secret\\path"));
        written.push({ path, data });
        return Promise.resolve();
      },
    },
    dialogs: {
      chooseSavePath: (o) => {
        dialogCalls.push(o);
        return Promise.resolve(opts.chosenPath === undefined ? "C:\\Users\\me\\out.csv" : opts.chosenPath);
      },
      chooseOpenPath: () => Promise.resolve(opts.openPath === undefined ? null : opts.openPath),
      chooseFolder: () => Promise.resolve(opts.folderPath === undefined ? null : opts.folderPath),
    },
    workspace,
    watcher: { watchFolder: (folder) => { watched.push(folder); } },
    ...(opts.progress === undefined ? {} : { progress: opts.progress }),
    ...(opts.diagnostics === undefined ? {} : { diagnostics: opts.diagnostics }),
    autosave: createAutosaveStore(files, "C:\\data", () => workspace.get().autosaveFolder),
    session: createSessionStore(files, "C:\\data"),
    onReadyToClose: (answer) => { closeAnswers.push(answer); },
    clock: { nowIso: () => "2026-12-15T10:00:00.000Z" },
    newId: () => `res${String((n += 1))}`,
    nowMs: (() => {
      let t = 1000;
      return () => (t += 25);
    })(),
  };
  return { handlers: createHandlers(deps), openedFolders, savedPrefs, requests, files, store, written, dialogCalls, workspace, watched, savedSettings, opened, fetched, copied, assistantStore, sso, ssoRequests, windows, cleared, settingsWrites, closeAnswers };
}
const run = { requestId: "r1", environmentId: "env-dev", tabId: "tab-1", sql: "select a, b from t", binds: {} };

describe("runQuery", () => {
  it("returns the result, a result id and the duration, and records history", async () => {
    const s = setup();
    const r = await s.handlers.runQuery(run);
    expect(r.ok && r.value.resultId).toBe("res1");
    expect(r.ok && unpackResult(r.value.packed).rows).toEqual([["1", "x"], ["2", "y"]]);
    expect(r.ok && r.value.durationMs).toBe(25);
    expect(s.store.rows).toEqual([{ id: 1, environmentId: "env-dev", tabId: "tab-1", sql: "select a, b from t", rowCount: 2, durationMs: 25, executedAt: "2026-12-15T10:00:00.000Z" }]);
  });
  it("sends the environment's tenant, credentials and the filled-in SQL, but history keeps the placeholders", async () => {
    const s = setup();
    await s.handlers.runQuery({ ...run, sql: "select a from t where n = :n", binds: { n: { type: "text", value: "O'Brien" } } });
    const sent = s.requests[0];
    expect(sent?.url).toBe("https://tenant.example.com/xmlpserver/services/PublicReportService_v11");
    const b64 = /<pub:item>([A-Za-z0-9+/=]{20,})<\/pub:item>/.exec(sent?.body ?? "")?.[1] ?? "";
    expect(decodeBase64Utf8(b64)).toContain("n = 'O''Brien'");
    expect(s.store.rows[0]?.sql).toBe("select a from t where n = :n");
  });
  it("applies the row limit from the editor settings and truncates", async () => {
    const s = setup();
    await s.handlers.savePreferences({ preferences: { ...DEFAULT_PREFERENCES, rowLimit: 1 } });
    const r = await s.handlers.runQuery(run);
    expect(r.ok && unpackResult(r.value.packed).rows).toHaveLength(1);
    expect(r.ok && unpackResult(r.value.packed).truncated).toBe(true);
  });
  it("uses a row limit set for this run instead of the one in the settings", async () => {
    const s = setup();
    const r = await s.handlers.runQuery({ ...run, rowLimit: 1, timeoutSeconds: 5 });
    expect(r.ok && unpackResult(r.value.packed).rows).toHaveLength(1);
    expect(r.ok && unpackResult(r.value.packed).truncated).toBe(true);
    // The next run, without limits, is back on the settings.
    const again = await s.handlers.runQuery({ ...run, requestId: "r2" });
    expect(again.ok && unpackResult(again.value.packed).rows).toHaveLength(2);
  });
  it("fails clearly for an unknown environment", async () => {
    const r = await setup().handlers.runQuery({ ...run, environmentId: "nope" });
    expect(r).toMatchObject({ ok: false, error: { kind: "not_found" } });
  });
  it("reports missing bind values without calling the network", async () => {
    const s = setup();
    const r = await s.handlers.runQuery({ ...run, sql: "select 1 from t where a = :a" });
    expect(r).toMatchObject({ ok: false, error: { kind: "binds" } });
    expect(s.requests).toHaveLength(0);
  });
  it("blocks writes before any network call, and does not record them", async () => {
    const s = setup();
    const r = await s.handlers.runQuery({ ...run, sql: "delete from t" });
    expect(r).toMatchObject({ ok: false, error: { kind: "validation" } });
    expect(s.requests).toHaveLength(0);
    expect(s.store.rows).toHaveLength(0);
  });
  it("blocks a write smuggled through a bind value", async () => {
    const s = setup();
    const r = await s.handlers.runQuery({ ...run, sql: "select 1 from t where a = :a", binds: { a: { type: "text", value: "x'; delete from t; --" } } });
    expect(r.ok).toBe(true);
    const b64 = /<pub:item>([A-Za-z0-9+/=]{20,})<\/pub:item>/.exec(s.requests[0]?.body ?? "")?.[1] ?? "";
    expect(decodeBase64Utf8(b64)).toContain("'x''; delete from t; --'");
  });
  it("reports a missing saved password without leaking anything", async () => {
    const s = setup({ password: null });
    const r = await s.handlers.runQuery(run);
    expect(r).toMatchObject({ ok: false, error: { kind: "auth" } });
    expect(JSON.stringify(r)).not.toContain(PASSWORD);
  });
  it("turns server errors into plain failures and records the attempt", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 500, body: "<x/>" }) });
    const r = await s.handlers.runQuery(run);
    expect(r.ok).toBe(false);
    expect(s.store.rows[0]).toMatchObject({ rowCount: null });
  });
  it("never puts the password, tenant or rows in a failure", async () => {
    const s = setup({ respond: () => Promise.reject(new Error(`boom ${PASSWORD} https://tenant.example.com`)) });
    const r = await s.handlers.runQuery(run);
    expect(JSON.stringify(r)).not.toMatch(/S3cret|tenant\.example/);
  });
  it("keeps working when history fails", async () => {
    const r = await setup({ historyBroken: true }).handlers.runQuery(run);
    expect(r.ok).toBe(true);
  });
  it("can be cancelled by request id", async () => {
    const s = setup({
      respond: (r) =>
        new Promise<HttpResponse>((_res, rej) => {
          r.signal.addEventListener("abort", () => { rej(new Error("aborted")); });
        }),
    });
    const pending = s.handlers.runQuery(run);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect((await s.handlers.cancelQuery({ requestId: "r1" })).ok).toBe(true);
    expect(await pending).toMatchObject({ ok: false, error: { kind: "cancelled" } });
  });
  it("refuses a second query with the same request id while one runs, and allows it afterwards", async () => {
    let release: (() => void) | undefined;
    const s = setup({
      respond: () =>
        new Promise<HttpResponse>((resolve) => {
          release = () => { resolve({ status: 200, body: envelope(ROWS) }); };
        }),
    });
    const first = s.handlers.runQuery(run);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await s.handlers.runQuery(run)).toMatchObject({ ok: false, error: { kind: "duplicate_request" } });
    release?.();
    expect((await first).ok).toBe(true);
    const again = s.handlers.runQuery(run);
    await new Promise((resolve) => setTimeout(resolve, 10));
    release?.();
    expect((await again).ok).toBe(true);
  });
  it("cancelling an unknown request is harmless", async () => {
    expect((await setup().handlers.cancelQuery({ requestId: "nothing" })).ok).toBe(true);
  });
});

describe("testConnection and loadMetadata", () => {
  it("tests the connection with a trivial query", async () => {
    const s = setup();
    const r = await s.handlers.testConnection({ requestId: "t1", environmentId: "env-dev" });
    expect(r.ok).toBe(true);
    const b64 = /<pub:item>([A-Za-z0-9+/=]{20,})<\/pub:item>/.exec(s.requests[0]?.body ?? "")?.[1] ?? "";
    expect(decodeBase64Utf8(b64)).toMatch(/^SELECT 1 AS ok FROM dual/);
    expect(s.store.rows).toHaveLength(0);
  });
  it("lists names from the first column, and passes the table name as a bound text value", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 200, body: envelope("<ROWSET><ROW><C>ID</C></ROW><ROW><C>NAME</C></ROW></ROWSET>") }) });
    const r = await s.handlers.loadMetadata({ requestId: "m1", environmentId: "env-dev", scope: "columns", table: "per_all_people_f" });
    expect(r).toEqual({ ok: true, value: { names: ["ID", "NAME"] } });
    const b64 = /<pub:item>([A-Za-z0-9+/=]{20,})<\/pub:item>/.exec(s.requests[0]?.body ?? "")?.[1] ?? "";
    expect(decodeBase64Utf8(b64)).toContain("table_name = 'PER_ALL_PEOPLE_F'");
  });
});

describe("the encoding of a file", () => {
  const path = "C:\\q\\a.sql";
  it("stays the same on Save, and a new file is UTF-8", async () => {
    const s = setup();
    s.files.externalWrite(path, "x");
    s.files.binary.set(path, encodeText("select 'é'", "utf16le"));
    expect(await s.handlers.readFile({ path })).toEqual({ ok: true, value: { text: "select 'é'" } });
    expect(await s.handlers.saveFile({ path, text: "select 'è'" })).toMatchObject({ ok: true });
    expect(s.files.binary.get(path)).toEqual(encodeText("select 'è'", "utf16le"));
  });
  it("is refused when it is not Unicode, and the file cannot be replaced", async () => {
    const s = setup();
    s.files.externalWrite(path, "x");
    s.files.binary.set(path, new Uint8Array([0x63, 0xe9]));
    expect(await s.handlers.readFile({ path })).toMatchObject({ ok: false, error: { kind: "encoding" } });
    expect(await s.handlers.saveFile({ path, text: "new" })).toMatchObject({ ok: false, error: { kind: "not_read" } });
  });
  it("does not matter for a file that is too large to open", async () => {
    const s = setup();
    s.files.externalWrite(path, "x".repeat(5_000_001));
    expect(await s.handlers.readFile({ path })).toMatchObject({ ok: false, error: { kind: "too_large" } });
  });
});

describe("exportResults", () => {
  it("exports CSV through the save dialog, adds the extension, and has no notice for Dev", async () => {
    const s = setup({ chosenPath: "C:\\Users\\me\\out" });
    const q = await s.handlers.runQuery(run);
    const id = q.ok ? q.value.resultId : "";
    const r = await s.handlers.exportResults({ resultId: id, format: "csv", delimiter: ";", title: "a" });
    expect(r).toEqual({ ok: true, value: { saved: true, fileName: "out.csv", notice: null } });
    expect(s.dialogCalls).toEqual([{ defaultName: "a_DEV_20261215.csv", kind: "csv" }]);
    expect(s.written.map((w) => ({ path: w.path, data: textOf(w.data) }))).toEqual([{ path: "C:\\Users\\me\\out.csv", data: "\uFEFFA;B\r\n1;x\r\n2;y\r\n" }]);
  });
  it("leaves the byte-order mark out when asked to", async () => {
    const s = setup({ chosenPath: "C:\\Users\\me\\out" });
    const q = await s.handlers.runQuery(run);
    await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "csv", bom: false, title: "a" });
    expect(textOf(s.written[0]?.data)).toBe("A,B\r\n1,x\r\n2,y\r\n");
  });
  it("writes what an export was, never its rows, its file name or its folder, to the diagnostic log", async () => {
    const events: { event: string; fields: Record<string, unknown> }[] = [];
    const s = setup({ chosenPath: "C:\\Users\\me\\secret-folder\\people", diagnostics: (event, fields) => events.push({ event, fields: { ...fields } }) });
    const q = await s.handlers.runQuery(run);
    const id = q.ok ? q.value.resultId : "";
    await s.handlers.exportResults({ resultId: id, format: "csv", title: "a" });
    await s.handlers.exportResults({ resultId: id, format: "xlsx", rowOrder: [1], title: "a" });
    const ends = events.filter((e) => e.event === "export.end");
    expect(ends.map((e) => e.fields)).toMatchObject([
      { environmentId: "env-dev", environmentType: "dev", format: "csv", rows: 2, filtered: false, ok: true },
      { environmentId: "env-dev", environmentType: "dev", format: "xlsx", rows: 1, filtered: true, ok: true },
    ]);
    expect(typeof ends[0]?.fields["bytes"]).toBe("number");
    const text = JSON.stringify(events.filter((e) => e.event.startsWith("export.")));
    for (const secret of ["secret-folder", "people", "a.csv", ":\"x\"", ":\"y\""]) expect(text).not.toContain(secret);
  });
  it("logs a cancelled export and a failed write", async () => {
    const events: string[] = [];
    const cancelled = setup({ chosenPath: null, diagnostics: (event) => events.push(event) });
    const q1 = await cancelled.handlers.runQuery(run);
    await cancelled.handlers.exportResults({ resultId: q1.ok ? q1.value.resultId : "", format: "csv", title: "a" });
    const failing = setup({ chosenPath: "C:\\o", writerFails: true, diagnostics: (event, fields) => events.push(`${event}:${String(fields?.["ok"])}`) });
    const q2 = await failing.handlers.runQuery(run);
    await failing.handlers.exportResults({ resultId: q2.ok ? q2.value.resultId : "", format: "csv", title: "a" });
    expect(events).toContain("export.cancelled");
    expect(events).toContain("export.end:false");
  });
  it("names the file after the environment that supplied the rows, whatever the window shows", async () => {
    const s = setup({ environment: env({ type: "prod", name: "Production" }), chosenPath: "C:\\x\\out.csv" });
    const q = await s.handlers.runQuery(run);
    await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "csv", title: "active_workers.sql" });
    expect(s.dialogCalls[0]?.defaultName).toMatch(/^active_workers_PROD_\d{8}\.csv$/);
  });
  it("flags Prod exports with a notice and an Export info sheet in XLSX", async () => {
    const s = setup({ environment: env({ type: "prod", name: "Production" }), chosenPath: "C:\\x\\out.xlsx" });
    const q = await s.handlers.runQuery(run);
    const r = await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "xlsx", title: "a" });
    expect(r.ok && r.value.notice).toMatch(/data from Prod \("Production"\)/);
    const data = s.written[0]?.data;
    expect(data).toBeInstanceOf(Uint8Array);
    const files = unzipSync(data as Uint8Array);
    expect(strFromU8(files["xl/workbook.xml"] ?? new Uint8Array())).toContain("Export info");
    expect(strFromU8(files["xl/worksheets/sheet2.xml"] ?? new Uint8Array())).toContain("Production");
  });
  it("adds no info sheet for non-Prod XLSX", async () => {
    const s = setup({ chosenPath: "C:\\x\\out.xlsx" });
    const q = await s.handlers.runQuery(run);
    await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "xlsx", title: "a" });
    expect(strFromU8(unzipSync(s.written[0]?.data as Uint8Array)["xl/workbook.xml"] ?? new Uint8Array())).not.toContain("Export info");
  });
  it("exports only the chosen rows, in the chosen order", async () => {
    const s = setup({ chosenPath: "C:\\x\\out.csv" });
    const q = await s.handlers.runQuery(run);
    const id = q.ok ? q.value.resultId : "";
    const r = await s.handlers.exportResults({ resultId: id, format: "csv", title: "a", rowOrder: [1, 0, 1] });
    expect(r.ok).toBe(true);
    expect(textOf(s.written[0]?.data)).toBe("\uFEFFA,B\r\n2,y\r\n1,x\r\n2,y\r\n");
  });
  it("exports no data rows for an empty selection", async () => {
    const s = setup({ chosenPath: "C:\\x\\out.csv" });
    const q = await s.handlers.runQuery(run);
    await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "csv", title: "a", rowOrder: [] });
    expect(textOf(s.written[0]?.data)).toBe("\uFEFFA,B\r\n");
  });
  it("refuses row positions outside the result, and shows no dialog", async () => {
    const s = setup({ chosenPath: "C:\\x\\out.csv" });
    const q = await s.handlers.runQuery(run);
    const r = await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "csv", title: "a", rowOrder: [0, 2] });
    expect(r).toMatchObject({ ok: false, error: { kind: "invalid_rows" } });
    expect(s.dialogCalls).toHaveLength(0);
    expect(s.written).toHaveLength(0);
  });
  it("notes the subset in a Prod XLSX Export info sheet", async () => {
    const s = setup({ environment: env({ type: "prod", name: "Production" }), chosenPath: "C:\\x\\out.xlsx" });
    const q = await s.handlers.runQuery(run);
    await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "xlsx", title: "a", rowOrder: [1] });
    const sheet = strFromU8(unzipSync(s.written[0]?.data as Uint8Array)["xl/worksheets/sheet2.xml"] ?? new Uint8Array());
    expect(sheet).toContain("Rows in the full result");
  });
  it("does nothing when the dialog is cancelled", async () => {
    const s = setup({ chosenPath: null });
    const q = await s.handlers.runQuery(run);
    const r = await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "csv", title: "a" });
    expect(r).toEqual({ ok: true, value: { saved: false, fileName: null, notice: null } });
    expect(s.written).toHaveLength(0);
  });
  it("fails for an unknown or expired result, and shows no dialog", async () => {
    const s = setup();
    expect(await s.handlers.exportResults({ resultId: "nope", format: "csv", title: "a" })).toMatchObject({ ok: false, error: { kind: "not_found" } });
    expect(s.dialogCalls).toHaveLength(0);
  });
  it("keeps one result for each tab, until the tab gets a new one or closes", async () => {
    const s = setup();
    const go = async (tabId: string, n: number): Promise<string> => {
      const q = await s.handlers.runQuery({ ...run, tabId, requestId: `r${String(n)}` });
      return q.ok ? q.value.resultId : "";
    };
    const canExport = async (resultId: string): Promise<boolean> => (await s.handlers.exportResults({ resultId, format: "csv", title: "a" })).ok;
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push(await go(`tab-${String(i)}`, i));
    expect(await Promise.all(ids.map(canExport))).toEqual([true, true, true, true, true, true]);
    const newer = await go("tab-0", 9);
    expect(await canExport(ids[0] ?? "")).toBe(false);
    expect(await canExport(newer)).toBe(true);
    await s.handlers.closeTab({ tabId: "tab-1" });
    expect(await canExport(ids[1] ?? "")).toBe(false);
    expect(await canExport(ids[2] ?? "")).toBe(true);
  });
  it("keeps the last result when a later run of the tab fails", async () => {
    let answer: HttpResponse = { status: 200, body: envelope(ROWS) };
    const s = setup({ respond: () => Promise.resolve(answer) });
    const q = await s.handlers.runQuery(run);
    answer = { status: 500, body: "" };
    expect((await s.handlers.runQuery({ ...run, requestId: "later" })).ok).toBe(false);
    expect((await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "csv", title: "a" })).ok).toBe(true);
  });
  it.each(["\\\\server\\share\\a.csv", "relative.csv", "C:\\..\\..\\a.csv", "C:\\a.csv:stream"])("refuses the dialog path %j", async (chosenPath) => {
    const s = setup({ chosenPath });
    const q = await s.handlers.runQuery(run);
    const r = await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "csv", title: "a" });
    expect(r).toMatchObject({ ok: false, error: { kind: "invalid_path" } });
    expect(s.written).toHaveLength(0);
  });
  it("reports a write failure in plain words without the system error text", async () => {
    const s = setup({ writerFails: true });
    const q = await s.handlers.runQuery(run);
    const r = await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "csv", title: "a" });
    expect(r).toMatchObject({ ok: false, error: { kind: "io" } });
    expect(JSON.stringify(r)).not.toContain("secret");
  });
});

describe("files", () => {
  it("reads allowed file types and reports missing files", async () => {
    const s = setup();
    s.files.files.set("C:\\q\\a.sql", "select 1 from dual");
    expect(await s.handlers.readFile({ path: "C:\\q\\a.sql" })).toEqual({ ok: true, value: { text: "select 1 from dual" } });
    expect(await s.handlers.readFile({ path: "C:\\q\\b.sql" })).toMatchObject({ ok: false, error: { kind: "not_found" } });
  });
  it.each(["C:\\Users\\me\\.ssh\\id_rsa", "C:\\Windows\\win.ini", "C:\\q\\a.exe", "C:\\q\\.sql", "C:\\q\\a.sql.exe"])("refuses to read %s", async (path) => {
    expect(await setup().handlers.readFile({ path })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
  });
  it("saves by temp file then rename, leaving no temp file", async () => {
    const s = setup();
    const r = await s.handlers.saveFile({ path: "C:\\q\\a.sql", text: "select 2 from dual" });
    expect(r).toEqual({ ok: true, value: { path: "C:\\q\\a.sql" } });
    expect(s.files.files.get("C:\\q\\a.sql")).toBe("select 2 from dual");
    expect([...s.files.files.keys()].some((k) => k.endsWith(".sqlsight-tmp"))).toBe(false);
  });
  it("keeps the old file when a save fails halfway", async () => {
    const s = setup();
    s.files.files.set("C:\\q\\a.sql", "old");
    await s.handlers.readFile({ path: "C:\\q\\a.sql" });
    s.files.failNext("writeTextSynced", ".sqlsight-tmp", 1, true);
    const r = await s.handlers.saveFile({ path: "C:\\q\\a.sql", text: "new" });
    expect(r).toMatchObject({ ok: false, error: { kind: "io" } });
    expect(s.files.files.get("C:\\q\\a.sql")).toBe("old");
    expect([...s.files.files.keys()].some((k) => k.endsWith(".sqlsight-tmp"))).toBe(false);
  });
  it("Save As uses the dialog, adds .sql, and handles cancel", async () => {
    const s = setup({ chosenPath: "C:\\q\\new" });
    expect(await s.handlers.saveFile({ path: null, text: "x", suggestedName: "mine.sql" })).toEqual({ ok: true, value: { path: "C:\\q\\new.sql" } });
    expect(s.dialogCalls[0]).toEqual({ defaultName: "mine.sql", kind: "sql" });
    expect(await setup({ chosenPath: null }).handlers.saveFile({ path: null, text: "x" })).toEqual({ ok: true, value: { path: null } });
  });
  it("refuses to save over other file types", async () => {
    expect(await setup().handlers.saveFile({ path: "C:\\Windows\\System32\\x.dll", text: "x" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
    expect(await setup().handlers.saveFile({ path: "C:\\q\\run.bat", text: "x" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
  });
});

describe("session", () => {
  const session = { schemaVersion: 1 as const, activeTabId: "t1", tabs: [{ id: "t1", title: "Query 1", filePath: null, environmentId: "env-dev" }] };
  it("returns null when none is saved, then round-trips", async () => {
    const s = setup();
    expect(await s.handlers.getSession({})).toEqual({ ok: true, value: null });
    expect((await s.handlers.saveSession({ session })).ok).toBe(true);
    expect(await s.handlers.getSession({})).toEqual({ ok: true, value: session });
  });
  it("recovers from a damaged session file", async () => {
    const s = setup();
    await s.handlers.saveSession({ session });
    await s.handlers.saveSession({ session: { ...session, activeTabId: null } });
    s.files.files.set("C:\\data\\session.json", "{broken");
    const r = await s.handlers.getSession({});
    expect(r.ok && r.value?.activeTabId).toBe("t1");
  });
  it("reports an unreadable session in plain words", async () => {
    const s = setup();
    s.files.files.set("C:\\data\\session.json", "{broken");
    expect(await s.handlers.getSession({})).toMatchObject({ ok: false, error: { kind: "session" } });
  });
  it("writes no query text or rows into the session file", async () => {
    const s = setup();
    await s.handlers.runQuery(run);
    await s.handlers.saveSession({ session });
    const text = s.files.files.get("C:\\data\\session.json") ?? "";
    expect(text).not.toMatch(/select|rows/i);
  });
});

describe("opening and the folder scope", () => {
  it("opens a file chosen in the dialog, trusts its folder and lists it as recent", async () => {
    const s = setup({ openPath: "D:\\Elsewhere\\a.sql", pinned: [] });
    s.files.files.set("D:\\Elsewhere\\a.sql", "select 1 from dual");
    const r = await s.handlers.openFile({ path: null });
    expect(r).toEqual({ ok: true, value: { opened: { path: "D:\\Elsewhere\\a.sql", text: "select 1 from dual" } } });
    expect(s.workspace.get().recentFiles).toEqual(["D:\\Elsewhere\\a.sql"]);
    expect(s.workspace.get().trustedFolders).toEqual(["D:\\Elsewhere"]);
    // Later reads in that folder are allowed without the dialog.
    s.files.files.set("D:\\Elsewhere\\b.sql", "select 2 from dual");
    expect(await s.handlers.readFile({ path: "D:\\Elsewhere\\b.sql" })).toMatchObject({ ok: true });
  });
  it("does nothing when the dialog is cancelled", async () => {
    const s = setup({ openPath: null });
    expect(await s.handlers.openFile({ path: null })).toEqual({ ok: true, value: { opened: null } });
    expect(s.workspace.writes).toBe(0);
  });
  it("opens a file in a pinned folder by path", async () => {
    const s = setup();
    s.files.files.set("C:\\q\\a.sql", "select 1 from dual");
    expect(await s.handlers.openFile({ path: "C:\\q\\a.sql" })).toMatchObject({ ok: true, value: { opened: { path: "C:\\q\\a.sql" } } });
  });
  it("refuses a path outside every pinned and trusted folder, without reading it", async () => {
    const s = setup();
    s.files.files.set("C:\\Secrets\\a.sql", "select password from t");
    expect(await s.handlers.openFile({ path: "C:\\Secrets\\a.sql" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
    expect(await s.handlers.readFile({ path: "C:\\Secrets\\a.sql" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
    expect(await s.handlers.saveFile({ path: "C:\\Secrets\\a.sql", text: "x" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
    expect(s.files.files.get("C:\\Secrets\\a.sql")).toBe("select password from t");
  });
  it("refuses a look-alike folder name", async () => {
    const s = setup();
    expect(await s.handlers.readFile({ path: "C:\\q2\\a.sql" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
  });
  it("refuses a dialog choice that is not a .sql or .txt file", async () => {
    const s = setup({ openPath: "C:\\q\\run.bat" });
    expect(await s.handlers.openFile({ path: null })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
    expect(s.workspace.writes).toBe(0);
  });
  it("reports a missing file", async () => {
    const s = setup();
    expect(await s.handlers.openFile({ path: "C:\\q\\gone.sql" })).toMatchObject({ ok: false, error: { kind: "not_found" } });
  });
});

describe("changes made outside the app", () => {
  const path = "C:\\q\\a.sql";
  async function opened() {
    const s = setup();
    s.files.files.set(path, "select 1 from dual");
    await s.handlers.readFile({ path });
    return s;
  }
  it("reports unchanged, modified and deleted files", async () => {
    const s = await opened();
    const state = () => s.handlers.checkFiles({ paths: [path] });
    expect(await state()).toEqual({ ok: true, value: { states: [{ path, state: "unchanged" }] } });
    s.files.externalWrite(path, "select 2 from dual");
    expect(await state()).toEqual({ ok: true, value: { states: [{ path, state: "modified" }] } });
    s.files.files.delete(path);
    expect(await state()).toEqual({ ok: true, value: { states: [{ path, state: "deleted" }] } });
  });
  it("says unknown for files it has not read and for paths outside the allowed folders", async () => {
    const s = await opened();
    const r = await s.handlers.checkFiles({ paths: ["C:\\q\\never_read.sql", "C:\\Secrets\\a.sql"] });
    expect(r).toEqual({ ok: true, value: { states: [{ path: "C:\\q\\never_read.sql", state: "unknown" }, { path: "C:\\Secrets\\a.sql", state: "unknown" }] } });
  });
  it("refuses to save over a file that changed, and keeps the other program's version", async () => {
    const s = await opened();
    s.files.externalWrite(path, "their version");
    const r = await s.handlers.saveFile({ path, text: "my version" });
    expect(r).toMatchObject({ ok: false, error: { kind: "external_change" } });
    expect(s.files.files.get(path)).toBe("their version");
  });
  it("saves over a changed file only when told to, and then trusts the new state", async () => {
    const s = await opened();
    s.files.externalWrite(path, "their version");
    expect(await s.handlers.saveFile({ path, text: "my version", overwriteExternal: true })).toEqual({ ok: true, value: { path } });
    expect(s.files.files.get(path)).toBe("my version");
    expect(await s.handlers.saveFile({ path, text: "my version 2" })).toEqual({ ok: true, value: { path } });
  });
  it("refuses to quietly recreate a deleted file, but can when told to", async () => {
    const s = await opened();
    s.files.files.delete(path);
    expect(await s.handlers.saveFile({ path, text: "mine" })).toMatchObject({ ok: false, error: { kind: "external_change" } });
    expect(await s.handlers.saveFile({ path, text: "mine", overwriteExternal: true })).toMatchObject({ ok: true });
    expect(s.files.files.get(path)).toBe("mine");
  });
  it("saves normally when nothing changed, and leaves no temp file", async () => {
    const s = await opened();
    expect(await s.handlers.saveFile({ path, text: "select 3 from dual" })).toMatchObject({ ok: true });
    expect([...s.files.files.keys()].some((k) => k.endsWith(".sqlsight-tmp"))).toBe(false);
  });
  it("Save As to a new file trusts its folder and records it as recent", async () => {
    const s = setup({ chosenPath: "D:\\New\\fresh", pinned: [] });
    expect(await s.handlers.saveFile({ path: null, text: "select 1 from dual", suggestedName: "q.sql" })).toEqual({ ok: true, value: { path: "D:\\New\\fresh.sql" } });
    expect(s.workspace.get().recentFiles).toEqual(["D:\\New\\fresh.sql"]);
    expect(await s.handlers.saveFile({ path: "D:\\New\\fresh.sql", text: "select 2 from dual" })).toMatchObject({ ok: true });
  });
});

describe("pinned folders", () => {
  it("lists .sql and .txt files in name order, ignoring other files, and marks a missing folder", async () => {
    const s = setup({ pinned: ["C:\\q", "C:\\gone"] });
    for (const name of ["b.sql", "A.sql", "notes.txt", "run.bat", "image.png"]) s.files.files.set(`C:\\q\\${name}`, "x");
    s.files.files.set("C:\\q\\sub\\deep.sql", "x");
    s.files.addDir("C:\\q");
    const r = await s.handlers.getWorkspace({});
    expect(r.ok && r.value.pinned.map((p) => [p.path, p.available, p.files.map((f) => f.name)])).toEqual([
      ["C:\\q", true, ["A.sql", "b.sql", "notes.txt"]],
      ["C:\\gone", false, []],
    ]);
  });
  it("pins the folder chosen in the dialog, and does nothing if cancelled", async () => {
    const s = setup({ pinned: [], folderPath: "D:\\Team Queries" });
    const r = await s.handlers.pinFolder({});
    expect(r.ok && r.value.pinned.map((p) => p.path)).toEqual(["D:\\Team Queries"]);
    const none = setup({ pinned: [], folderPath: null });
    const r2 = await none.handlers.pinFolder({});
    expect(r2.ok && r2.value.pinned).toEqual([]);
  });
  it("unpins a folder, which also stops files there from being opened", async () => {
    const s = setup({ pinned: ["C:\\q"] });
    s.files.files.set("C:\\q\\a.sql", "x");
    const r = await s.handlers.unpinFolder({ path: "C:\\q" });
    expect(r.ok && r.value.pinned).toEqual([]);
    expect(await s.handlers.readFile({ path: "C:\\q\\a.sql" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
  });
  it("lists recent files with their names", async () => {
    const s = setup({ openPath: "C:\\q\\a.sql" });
    s.files.files.set("C:\\q\\a.sql", "x");
    await s.handlers.openFile({ path: null });
    const r = await s.handlers.getWorkspace({});
    expect(r.ok && r.value.recent).toEqual([{ path: "C:\\q\\a.sql", name: "a.sql" }]);
  });
});

describe("autosave", () => {
  it("writes, reads and clears a tab's copy", async () => {
    const s = setup();
    expect(await s.handlers.readAutosave({ docId: "t1", kind: "untitled" })).toEqual({ ok: true, value: { text: null, fileChanged: false } });
    expect(await s.handlers.writeAutosave({ docId: "t1", kind: "untitled", text: "select 1 from dual" })).toEqual({ ok: true, value: null });
    expect(await s.handlers.readAutosave({ docId: "t1", kind: "untitled" })).toEqual({ ok: true, value: { text: "select 1 from dual", fileChanged: false } });
    expect(await s.handlers.clearAutosave({ docId: "t1" })).toEqual({ ok: true, value: null });
    expect(await s.handlers.readAutosave({ docId: "t1", kind: "untitled" })).toEqual({ ok: true, value: { text: null, fileChanged: false } });
  });
  it("reports a failed write generically", async () => {
    const s = setup();
    s.files.failNext("writeTextSynced", "t1.sql", 1);
    const r = await s.handlers.writeAutosave({ docId: "t1", kind: "edit", text: "secret text" });
    expect(r).toMatchObject({ ok: false, error: { kind: "io" } });
    expect(JSON.stringify(r)).not.toContain("secret text");
  });
});

describe("edits kept while the app was closed", () => {
  const path = "C:\\q\\a.sql";
  const read = { docId: "t1", kind: "edit" as const };
  /** Edits to a file are autosaved, then the app starts again on the same disk. */
  async function restarted(change: (files: MemoryFs) => void) {
    const first = setup();
    first.files.externalWrite(path, "first");
    await first.handlers.readFile({ path });
    await first.handlers.writeAutosave({ ...read, text: "my edits", filePath: path });
    change(first.files);
    const second = setup({ files: first.files });
    const file = await second.handlers.readFile({ path });
    return { s: second, file, copy: await second.handlers.readAutosave(read) };
  }
  it("says nothing when the file is the same", async () => {
    const { s, copy } = await restarted(() => undefined);
    expect(copy).toEqual({ ok: true, value: { text: "my edits", fileChanged: false } });
    expect(await s.handlers.saveFile({ path, text: "my edits" })).toMatchObject({ ok: true });
  });
  it("says so when another program changed the file, and Save then refuses to replace it unasked", async () => {
    const { s, copy } = await restarted((files) => { files.externalWrite(path, "theirs"); });
    expect(copy).toEqual({ ok: true, value: { text: "my edits", fileChanged: true } });
    expect(await s.handlers.checkFiles({ paths: [path] })).toEqual({ ok: true, value: { states: [{ path, state: "modified" }] } });
    expect(await s.handlers.saveFile({ path, text: "my edits" })).toMatchObject({ ok: false, error: { kind: "external_change" } });
    expect(s.files.files.get(path)).toBe("theirs");
  });
  it("still says so at the start after that, when more was typed in between", async () => {
    const { s } = await restarted((files) => { files.externalWrite(path, "theirs"); });
    await s.handlers.writeAutosave({ ...read, text: "my edits, more", filePath: path });
    const third = setup({ files: s.files });
    await third.handlers.readFile({ path });
    expect(await third.handlers.readAutosave(read)).toEqual({ ok: true, value: { text: "my edits, more", fileChanged: true } });
  });
  it("says nothing when the file now holds the same text as the copy", async () => {
    const { copy } = await restarted((files) => { files.externalWrite(path, "my edits"); });
    expect(copy).toMatchObject({ value: { fileChanged: false } });
  });
  it("ignores a damaged record and one that names a file outside the allowed folders", async () => {
    const record = "C:\\data\\autosave\\edits\\t1.base.json";
    const damaged = await restarted((files) => { files.externalWrite(path, "theirs"); files.externalWrite(record, "{broken"); });
    expect(damaged.copy).toMatchObject({ value: { text: "my edits", fileChanged: false } });
    const outside = await restarted((files) => {
      files.externalWrite("C:\\Secrets\\a.sql", "secret");
      files.externalWrite(record, JSON.stringify({ schemaVersion: 1, path: "C:\\Secrets\\a.sql", file: null }));
    });
    expect(outside.copy).toMatchObject({ value: { fileChanged: false } });
  });
  it("lists the copies with their files, and reports a folder that cannot be read", async () => {
    const { s } = await restarted(() => undefined);
    await s.handlers.writeAutosave({ docId: "t2", kind: "untitled", text: "select 2" });
    expect(await s.handlers.listAutosaves({})).toEqual({ ok: true, value: { copies: [{ docId: "t1", kind: "edit", path }, { docId: "t2", kind: "untitled", path: null }] } });
    s.files.listDir = () => Promise.reject(new Error("EACCES C:\\secret"));
    const failed = await s.handlers.listAutosaves({});
    expect(failed).toMatchObject({ ok: false, error: { kind: "io" } });
    expect(JSON.stringify(failed)).not.toContain("secret");
  });
});

describe("keeping my version", () => {
  const path = "C:\\q\\a.sql";
  const check = async (s: ReturnType<typeof setup>) => {
    const r = await s.handlers.checkFiles({ paths: [path] });
    return r.ok ? r.value.states[0]?.state : r.error.kind;
  };
  async function changed() {
    const s = setup();
    s.files.externalWrite(path, "first");
    await s.handlers.readFile({ path });
    s.files.externalWrite(path, "theirs");
    return s;
  }
  it("accepts the changed file, saves without a question, and reports the next change", async () => {
    const s = await changed();
    expect(await check(s)).toBe("modified");
    expect(await s.handlers.acceptFile({ path })).toEqual({ ok: true, value: null });
    expect(await check(s)).toBe("unchanged");
    s.files.externalWrite(path, "theirs again");
    expect(await check(s)).toBe("modified");
    expect(await s.handlers.saveFile({ path, text: "mine" })).toMatchObject({ ok: false, error: { kind: "external_change" } });
    await s.handlers.acceptFile({ path });
    expect(await s.handlers.saveFile({ path, text: "mine" })).toMatchObject({ ok: true });
    expect(s.files.files.get(path)).toBe("mine");
  });
  it("accepts a deleted file, and reports it when it comes back", async () => {
    const s = await changed();
    s.files.files.delete(path);
    expect(await check(s)).toBe("deleted");
    await s.handlers.acceptFile({ path });
    expect(await check(s)).toBe("unchanged");
    s.files.externalWrite(path, "back again");
    expect(await check(s)).toBe("modified");
  });
  it("does not ask again at the next start", async () => {
    const s = await changed();
    await s.handlers.acceptFile({ path });
    await s.handlers.writeAutosave({ docId: "t1", kind: "edit", text: "mine", filePath: path });
    const next = setup({ files: s.files });
    await next.handlers.readFile({ path });
    expect(await next.handlers.readAutosave({ docId: "t1", kind: "edit" })).toEqual({ ok: true, value: { text: "mine", fileChanged: false } });
  });
  it("is refused for a file that was never read and for one outside the allowed folders", async () => {
    const s = setup();
    s.files.externalWrite(path, "precious");
    expect(await s.handlers.acceptFile({ path })).toMatchObject({ ok: false, error: { kind: "not_read" } });
    expect(await s.handlers.saveFile({ path, text: "mine" })).toMatchObject({ ok: false, error: { kind: "not_read" } });
    expect(await s.handlers.acceptFile({ path: "C:\\Secrets\\a.sql" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
  });
  it("changes nothing when the file cannot be checked", async () => {
    const s = await changed();
    const stat = s.files.stat.bind(s.files);
    s.files.stat = () => Promise.reject(new Error("EACCES C:\\q"));
    expect(await s.handlers.acceptFile({ path })).toMatchObject({ ok: false, error: { kind: "io" } });
    s.files.stat = stat;
    expect(await check(s)).toBe("modified");
  });
});

describe("files whose text was never read", () => {
  const path = "C:\\q\\a.sql";
  it("are never replaced, not even with the overwrite flag", async () => {
    const s = setup();
    s.files.externalWrite(path, "precious");
    s.files.failNext("readText", "a.sql", 1);
    expect(await s.handlers.readFile({ path })).toMatchObject({ ok: false, error: { kind: "io" } });
    for (const extra of [{}, { overwriteExternal: true }]) {
      expect(await s.handlers.saveFile({ path, text: "", ...extra })).toMatchObject({ ok: false, error: { kind: "not_read" } });
    }
    expect(s.files.files.get(path)).toBe("precious");
    // Once it can be read, it can be saved.
    await s.handlers.readFile({ path });
    expect(await s.handlers.saveFile({ path, text: "new" })).toMatchObject({ ok: true });
  });
  it("are reported as changed when they were missing at first and then came back", async () => {
    const s = setup();
    expect(await s.handlers.readFile({ path })).toMatchObject({ ok: false, error: { kind: "not_found" } });
    s.files.externalWrite(path, "back again");
    expect(await s.handlers.checkFiles({ paths: [path] })).toEqual({ ok: true, value: { states: [{ path, state: "modified" }] } });
    expect(await s.handlers.saveFile({ path, text: "" })).toMatchObject({ ok: false, error: { kind: "external_change" } });
    expect(s.files.files.get(path)).toBe("back again");
  });
});

describe("closing", () => {
  it("passes the window's answer on", async () => {
    const s = setup();
    expect(await s.handlers.readyToClose({ answer: "failed" })).toEqual({ ok: true, value: null });
    expect(s.closeAnswers).toEqual(["failed"]);
  });
});

describe("watching open files", () => {
  it("watches the folder of a file once it is read, opened or saved", async () => {
    const s = setup({ pinned: ["C:\\q"] });
    s.files.files.set("C:\\q\\a.sql", "x");
    await s.handlers.readFile({ path: "C:\\q\\a.sql" });
    await s.handlers.saveFile({ path: "C:\\q\\a.sql", text: "y" });
    expect(s.watched).toEqual(["C:\\q", "C:\\q"]);
  });
  it("does not watch a folder for a file that was refused", async () => {
    const s = setup({ pinned: ["C:\\q"] });
    await s.handlers.readFile({ path: "C:\\Secrets\\a.sql" });
    expect(s.watched).toEqual([]);
  });
});

describe("storage and settings hooks", () => {
  it("reports where the app keeps its files", async () => {
    const r = await setup().handlers.getStoragePaths({});
    expect(r.ok && r.value.logs).toBe("C:\\data\\logs");
  });
  it("opens a folder it knows by name, and nothing else", async () => {
    const s = setup();
    expect(await s.handlers.openStorageFolder({ target: "metadata" })).toEqual({ ok: true, value: null });
    expect(s.openedFolders).toEqual(["C:\\data\\metadata"]);
    // A name outside the list never reaches the explorer.
    const bad = await s.handlers.openStorageFolder({ target: "C:\\Windows" as never });
    expect(bad.ok).toBe(false);
    expect(s.openedFolders).toHaveLength(1);
  });
  it("tells the shell when preferences were saved, so the diagnostic switch can follow", async () => {
    const s = setup();
    await s.handlers.savePreferences({ preferences: { ...DEFAULT_PREFERENCES, diagnosticsEnabled: false } });
    expect(s.savedPrefs.map((p) => p.diagnosticsEnabled)).toEqual([false]);
  });
});

describe("history channels", () => {
  it("keeps each tab's queries apart and removes a tab's entries when asked", async () => {
    const s = setup({});
    const runIn = (tabId: string, sql: string) => s.handlers.runQuery({ requestId: `r${Math.random().toString(36).slice(2, 10)}`, environmentId: "env-dev", tabId, sql, binds: {} });
    await runIn("tab-a", "select 1 from dual");
    await runIn("tab-b", "select 2 from dual");
    await runIn("tab-a", "select 3 from dual");
    const a = await s.handlers.getHistory({ limit: 10, offset: 0, tabId: "tab-a" });
    expect(a.ok && a.value.entries.map((e) => e.sql)).toEqual(["select 3 from dual", "select 1 from dual"]);
    expect(await s.handlers.deleteTabHistory({ tabId: "tab-a" })).toEqual({ ok: true, value: null });
    const rest = await s.handlers.getHistory({ limit: 10, offset: 0 });
    expect(rest.ok && rest.value.entries.map((e) => e.sql)).toEqual(["select 2 from dual"]);
  });

  const run = (s: ReturnType<typeof setup>, sql: string) => s.handlers.runQuery({ requestId: `r${Math.random().toString(36).slice(2, 10)}`, environmentId: "env-dev", tabId: "tab-1", sql, binds: {} });

  it("lists saved queries newest first, with a page size", async () => {
    const s = setup({});
    await run(s, "select 1 from dual");
    await run(s, "select 22 from dual");
    const all = await s.handlers.getHistory({ limit: 10, offset: 0 });
    expect(all.ok && all.value.entries.map((e) => e.sql)).toEqual(["select 22 from dual", "select 1 from dual"]);
    const one = await s.handlers.getHistory({ limit: 1, offset: 1 });
    expect(one.ok && one.value.entries.map((e) => e.sql)).toEqual(["select 1 from dual"]);
  });
  it("filters by text and environment", async () => {
    const s = setup({});
    await run(s, "select 1 from dual");
    await run(s, "select workers from dual");
    const hit = await s.handlers.getHistory({ text: "WORKERS", limit: 10, offset: 0 });
    expect(hit.ok && hit.value.entries).toHaveLength(1);
    const none = await s.handlers.getHistory({ environmentId: "other", limit: 10, offset: 0 });
    expect(none.ok && none.value.entries).toHaveLength(0);
  });
  it("sends only the stored fields: no rows, no password, no tenant", async () => {
    const s = setup({});
    await run(s, "select 1 from dual");
    const got = await s.handlers.getHistory({ limit: 10, offset: 0 });
    expect(got.ok && Object.keys(got.value.entries[0] ?? {}).sort()).toEqual(["durationMs", "environmentId", "executedAt", "id", "rowCount", "sql", "tabId"]);
  });
  it("deletes one entry and clears all", async () => {
    const s = setup({});
    await run(s, "select 1 from dual");
    await run(s, "select 2 from dual");
    const first = await s.handlers.getHistory({ limit: 10, offset: 0 });
    const id = first.ok ? first.value.entries[0]?.id ?? 0 : 0;
    await s.handlers.deleteHistoryEntry({ id });
    expect((await s.handlers.getHistory({ limit: 10, offset: 0 })).ok && s.store.rows.length).toBe(1);
    await s.handlers.clearHistory({});
    expect(s.store.rows).toHaveLength(0);
  });
  it("saves valid settings, persists them, and stops recording when switched off", async () => {
    const s = setup({});
    const r = await s.handlers.saveHistorySettings({ settings: { enabled: false, maxEntries: 50, retentionDays: null } });
    expect(r.ok).toBe(true);
    expect(s.savedSettings).toEqual([{ enabled: false, maxEntries: 50, retentionDays: null }]);
    await run(s, "select 1 from dual");
    expect(s.store.rows).toHaveLength(0);
    const got = await s.handlers.getHistorySettings({});
    expect(got.ok && got.value.enabled).toBe(false);
  });
  it("refuses invalid settings without saving them", async () => {
    const s = setup({});
    const r = await s.handlers.saveHistorySettings({ settings: { enabled: true, maxEntries: 0, retentionDays: 5 } });
    expect(r.ok).toBe(false);
    expect(s.savedSettings).toEqual([]);
  });
  it("reports a settings file that could not be written", async () => {
    const s = setup({ settingsSaveFails: true });
    const r = await s.handlers.saveHistorySettings({ settings: { enabled: true, maxEntries: 10, retentionDays: 5 } });
    expect(!r.ok && r.error.kind).toBe("io");
  });
  it("answers plainly when the database is broken", async () => {
    const s = setup({ historyBroken: true });
    s.store.list = () => { throw new Error("database is locked"); };
    const r = await s.handlers.getHistory({ limit: 10, offset: 0 });
    expect(!r.ok && r.error.kind).toBe("io");
    expect(JSON.stringify(r)).not.toContain("locked");
  });
});

describe("metadata cache", () => {
  const rowset = (names: string[]): string => `<ROWSET>${names.map((n) => `<ROW><C>${n}</C></ROW>`).join("")}</ROWSET>`;
  const sqlOf = (body: string | null): string => decodeBase64Utf8(/<pub:item>([A-Za-z0-9+/=]{20,})<\/pub:item>/.exec(body ?? "")?.[1] ?? "") ?? "";
  /** Answers each prefix query with names for that prefix, plus noise the app must drop. */
  const byPrefix = (r: HttpRequest): Promise<HttpResponse> => {
    const pattern = /LIKE '([A-Z0-9_$#\\%]+)'/.exec(sqlOf(r.body))?.[1] ?? "";
    const names: Record<string, string[]> = {
      "PER\\_%": ["PER_B", "PER_A", "per_lower", "DR$X", "PERX_NOT_MINE"],
      "PAY\\_%": ["PAY_X"],
    };
    return Promise.resolve({ status: 200, body: envelope(rowset(names[pattern] ?? [])) });
  };
  const hcm = (requestId: string) => ({ requestId, environmentId: "env-dev", applicationId: "hcm" as const });

  it("loads one application, one query per prefix, keeps only usable names with that prefix, and saves them", async () => {
    const s = setup({ respond: byPrefix });
    await s.handlers.saveMetadataSettings({ settings: { applications: DEFAULT_APPLICATIONS.map((a) => (a.id === "hcm" ? { ...a, prefixes: ["PER_", "PAY_"] } : a)) } });
    const r = await s.handlers.refreshMetadata(hcm("rf1"));
    expect(r.ok && r.value).toMatchObject({ tableCount: 3, incomplete: false, loadedAt: "2026-12-15T10:00:00.000Z" });
    // Two prefix queries and one columns query.
    expect(s.requests).toHaveLength(3);
    const got = await s.handlers.getMetadata({ environmentId: "env-dev" });
    expect(got).toEqual({
      ok: true,
      value: {
        applications: [
          { id: "hcm", loadedAt: "2026-12-15T10:00:00.000Z", count: 3 },
          { id: "financials", loadedAt: null, count: 0 },
          { id: "scm", loadedAt: null, count: 0 },
          { id: "common", loadedAt: null, count: 0 },
        ],
        tables: ["PAY_X", "PER_A", "PER_B"],
        views: [],
        columnTables: 0,
      },
    });
  });

  describe("columns of common objects", () => {
    const pairs = (rows: [string, string][]): string => `<ROWSET>${rows.map(([t, c]) => `<ROW><T>${t}</T><C>${c}</C></ROW>`).join("")}</ROWSET>`;
    /** Names include two common objects and one that is not; the columns query answers for the two common ones only. */
    const withColumns = (r: HttpRequest): Promise<HttpResponse> => {
      const sql = sqlOf(r.body);
      if (sql.includes("all_tab_columns")) {
        return Promise.resolve({ status: 200, body: envelope(pairs([["PER_ALL_PEOPLE_F", "PERSON_ID"], ["PER_ALL_PEOPLE_F", "EFFECTIVE_START_DATE"], ["PER_PERSON_NAMES_F", "LAST_NAME"]])) });
      }
      return Promise.resolve({ status: 200, body: envelope(rowset(["PER_ALL_PEOPLE_F", "PER_PERSON_NAMES_F", "PER_OBSCURE_THING"])) });
    };
    const single = (s: ReturnType<typeof setup>) => s.handlers.saveMetadataSettings({ settings: { applications: DEFAULT_APPLICATIONS.map((a) => (a.id === "hcm" ? { ...a, prefixes: ["PER_"] } : a)) } });

    it("loads and saves the columns of the common objects the tenant has, in one query, and reports progress", async () => {
      const progress: { phase: string; done: number; total: number }[] = [];
      const s = setup({ respond: withColumns, progress: (p) => progress.push({ phase: p.phase, done: p.done, total: p.total }) });
      await single(s);
      const r = await s.handlers.refreshMetadata(hcm("rf1"));
      expect(r.ok && r.value.columnTables).toBe(2);
      expect(s.requests).toHaveLength(2);
      const sql = sqlOf(s.requests[1]?.body ?? "");
      // Every loaded name is asked for, the common ones first.
      expect(sql).toContain("table_name IN ('PER_ALL_PEOPLE_F', 'PER_PERSON_NAMES_F', 'PER_OBSCURE_THING')");
      expect(progress).toEqual([{ phase: "names", done: 0, total: 1 }, { phase: "columns", done: 0, total: 3 }]);
      const got = await s.handlers.getMetadata({ environmentId: "env-dev" });
      expect(got.ok && got.value.columnTables).toBe(2);
      const cols = await s.handlers.getColumns({ requestId: "c1", environmentId: "env-dev", table: "PER_ALL_PEOPLE_F" });
      expect(cols.ok && cols.value.names).toEqual(["PERSON_ID", "EFFECTIVE_START_DATE"]);
      expect(s.requests).toHaveLength(2);
    });

    it("asks for the columns in batches of 100", async () => {
      const many = Array.from({ length: 250 }, (_, i) => `PER_T${String(i).padStart(3, "0")}`);
      const s = setup({ respond: (r) => Promise.resolve({ status: 200, body: envelope(sqlOf(r.body).includes("all_tab_columns") ? pairs([]) : rowset(many)) }) });
      await single(s);
      await s.handlers.refreshMetadata(hcm("rf1"));
      expect(s.requests).toHaveLength(1 + 3);
    });

    it("keeps the saved names when the columns query fails", async () => {
      const s = setup({ respond: (r) => (sqlOf(r.body).includes("all_tab_columns") ? Promise.resolve({ status: 500, body: "" }) : withColumns(r)) });
      await single(s);
      const r = await s.handlers.refreshMetadata(hcm("rf1"));
      expect(r.ok && r.value).toMatchObject({ tableCount: 3, columnTables: 0 });
      const got = await s.handlers.getMetadata({ environmentId: "env-dev" });
      expect(got.ok && got.value.tables).toContain("PER_ALL_PEOPLE_F");
    });
  });

  it("asks only for upper-case tables and views, with the prefix escaped", async () => {
    const s = setup({ respond: byPrefix });
    await s.handlers.refreshMetadata(hcm("rf1"));
    const sql = sqlOf(s.requests[0]?.body ?? "");
    expect(sql).toContain("SELECT DISTINCT object_name, object_type FROM all_objects");
    expect(sql).toContain("object_type IN ('TABLE', 'VIEW')");
    expect(sql).toContain("object_name = UPPER(object_name)");
    expect(sql).toContain("LIKE 'PER\\_%' ESCAPE '\\'");
  });

  it("loads only the chosen application and leaves the others as they were", async () => {
    const s = setup({ respond: byPrefix });
    await s.handlers.refreshMetadata(hcm("rf1"));
    await s.handlers.refreshMetadata({ requestId: "rf2", environmentId: "env-dev", applicationId: "financials" });
    const got = await s.handlers.getMetadata({ environmentId: "env-dev" });
    expect(got.ok && got.value.applications.map((a) => a.loadedAt !== null)).toEqual([true, true, false, false]);
  });

  it("records an application that has nothing as loaded with zero names", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 200, body: envelope(rowset([])) }) });
    const r = await s.handlers.refreshMetadata(hcm("rf1"));
    expect(r.ok && r.value.tableCount).toBe(0);
    const got = await s.handlers.getMetadata({ environmentId: "env-dev" });
    expect(got.ok && got.value.applications[0]).toEqual({ id: "hcm", loadedAt: "2026-12-15T10:00:00.000Z", count: 0 });
  });

  it("refuses an application with no prefixes", async () => {
    const s = setup({ respond: byPrefix });
    await s.handlers.saveMetadataSettings({ settings: { applications: DEFAULT_APPLICATIONS.map((a) => (a.id === "hcm" ? { ...a, prefixes: [] } : a)) } });
    const r = await s.handlers.refreshMetadata(hcm("rf1"));
    expect(!r.ok && r.error.kind).toBe("no_prefixes");
    expect(s.requests).toHaveLength(0);
  });

  it("stops at the first failing prefix and saves nothing", async () => {
    let calls = 0;
    const s = setup({ respond: (r) => { calls += 1; return calls === 2 ? Promise.resolve({ status: 500, body: "boom" }) : byPrefix(r); } });
    const r = await s.handlers.refreshMetadata(hcm("rf1"));
    expect(r.ok).toBe(false);
    expect(calls).toBe(2);
    const got = await s.handlers.getMetadata({ environmentId: "env-dev" });
    expect(got.ok && got.value.applications.every((a) => a.loadedAt === null)).toBe(true);
  });

  it("can be stopped between prefixes", async () => {
    let calls = 0;
    const holder: { s?: ReturnType<typeof setup> } = {};
    const s = setup({ respond: (r) => { calls += 1; if (calls === 2) void holder.s?.handlers.cancelQuery({ requestId: "rf1" }); return byPrefix(r); } });
    holder.s = s;
    const r = await s.handlers.refreshMetadata(hcm("rf1"));
    expect(!r.ok && r.error.kind).toBe("cancelled");
    expect(calls).toBeLessThan(DEFAULT_APPLICATIONS[0]?.prefixes.length ?? 0);
  });

  it("refuses a second refresh for the same environment while one is running", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const s = setup({ respond: async (r) => { await gate; return byPrefix(r); } });
    const first = s.handlers.refreshMetadata(hcm("rf1"));
    const second = await s.handlers.refreshMetadata({ requestId: "rf2", environmentId: "env-dev", applicationId: "scm" });
    expect(!second.ok && second.error.kind).toBe("busy");
    release();
    expect((await first).ok).toBe(true);
  });

  it("refuses an unknown environment", async () => {
    const s = setup();
    expect((await s.handlers.refreshMetadata({ requestId: "rf1", environmentId: "nope", applicationId: "hcm" })).ok).toBe(false);
  });

  it("fetches a table's columns once, then answers from the cache", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 200, body: envelope(rowset(["PERSON_ID", "ATTRIBUTE1", "odd name"])) }) });
    const first = await s.handlers.getColumns({ requestId: "c1", environmentId: "env-dev", table: "zz_test_table" });
    expect(first).toEqual({ ok: true, value: { names: ["PERSON_ID", "ATTRIBUTE1"] } });
    expect(sqlOf(s.requests[0]?.body ?? "")).toContain("table_name = 'ZZ_TEST_TABLE'");
    const second = await s.handlers.getColumns({ requestId: "c2", environmentId: "env-dev", table: "ZZ_TEST_TABLE" });
    expect(second).toEqual(first);
    expect(s.requests).toHaveLength(1);
  });

  it("answers a common table from the columns that ship with the app, without asking the tenant", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 500, body: "" }) });
    const r = await s.handlers.getColumns({ requestId: "c1", environmentId: "env-dev", table: "per_all_people_f" });
    expect(r.ok && r.value.names).toContain("PERSON_ID");
    expect(s.requests).toHaveLength(0);
  });

  it("does not remember an unknown table", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 200, body: envelope(rowset([])) }) });
    await s.handlers.getColumns({ requestId: "c1", environmentId: "env-dev", table: "NOPE_T" });
    await s.handlers.getColumns({ requestId: "c2", environmentId: "env-dev", table: "NOPE_T" });
    expect(s.requests).toHaveLength(2);
  });

  it("saves and returns the prefix settings", async () => {
    const s = setup();
    const first = await s.handlers.getMetadataSettings({});
    expect(first.ok && first.value.applications).toEqual(DEFAULT_APPLICATIONS);
    const changed = DEFAULT_APPLICATIONS.map((a) => (a.id === "common" ? { ...a, prefixes: ["FND_"] } : a));
    expect(await s.handlers.saveMetadataSettings({ settings: { applications: changed } })).toEqual({ ok: true, value: { applications: changed } });
    expect(await s.handlers.getMetadataSettings({})).toEqual({ ok: true, value: { applications: changed } });
  });
});

describe("Preferences", () => {
  it("gives the defaults, then returns what was saved", async () => {
    const s = setup();
    expect(await s.handlers.getPreferences({})).toEqual({ ok: true, value: { theme: "splash", followSystemTheme: false, interfaceSize: 100, editorFontSize: 13, editorFont: "consolas", tabKey: "spaces2", wordWrap: false, lineNumbers: true, indentGuides: true, formatIndent: 2, format: { keywordCase: "preserve", commaPosition: "end", logicalOperator: "before", indentStyle: "standard", denseOperators: false, useTabs: false, expressionWidth: 50 }, showToolbar: true, showWhitespace: false, newTabEnvironmentId: null, rowLimit: 50, timeoutSeconds: 60, startPanelHidden: false, panelWidth: 260, resultsHeight: 280, diagnosticsEnabled: true } });
    const next = { theme: "dark" as const, followSystemTheme: true, interfaceSize: 150 as const, editorFontSize: 15, editorFont: "cascadia" as const, tabKey: "tab" as const, wordWrap: true, lineNumbers: false, indentGuides: false, formatIndent: 4 as const, format: { keywordCase: "upper" as const, commaPosition: "start" as const, logicalOperator: "after" as const, indentStyle: "tabularLeft" as const, denseOperators: true, useTabs: true, expressionWidth: 80 as const }, showToolbar: false, showWhitespace: true, newTabEnvironmentId: "env-1", rowLimit: 200, timeoutSeconds: 90, startPanelHidden: true, panelWidth: 300, resultsHeight: 320, diagnosticsEnabled: false };
    expect(await s.handlers.savePreferences({ preferences: next })).toEqual({ ok: true, value: next });
    expect(await s.handlers.getPreferences({})).toEqual({ ok: true, value: next });
  });
});

const ROW_VALUE = "SYNTHETIC-ROW-VALUE";
const faultWithValue = `<Envelope><Body><Fault><faultstring>ORA-01722: unable to convert string value containing ${ROW_VALUE} to a number: PERSON_NUMBER</faultstring></Fault></Body></Envelope>`;

describe("diagnostic log of a query", () => {
  it("keeps the kind and the ORA code of a database error, never its text", async () => {
    const events: { event: string; fields: Record<string, unknown> }[] = [];
    const s = setup({ respond: () => Promise.resolve({ status: 500, body: faultWithValue }), diagnostics: (event, fields) => events.push({ event, fields: { ...fields } }) });
    await s.handlers.runQuery(run);
    expect(events.find((x) => x.event === "query.end")?.fields).toMatchObject({ ok: false, kind: "database", code: "ORA-01722" });
    expect(JSON.stringify(events)).not.toContain(ROW_VALUE);
  });
});

describe("Ask AI", () => {
  const parts = { sql: "SELECT * FROM PER_ALL_PEOPLE_F", error: "ORA-00942: table or view does not exist", schema: [{ table: "PER_ALL_PEOPLE_F", columns: ["PERSON_ID"] }] };
  const ask = { question: buildQuestion(parts) };

  it("opens Claude in the browser with the query, the error and the columns", async () => {
    const s = setup();
    const r = await s.handlers.askAssistant(ask);
    expect(r).toEqual({ ok: true, value: { providerName: "Claude", copied: false, truncated: false } });
    expect(s.opened).toHaveLength(1);
    const url = new URL(s.opened[0] ?? "");
    expect(url.host).toBe("claude.ai");
    const q = url.searchParams.get("q") ?? "";
    expect(q).toContain("SELECT * FROM PER_ALL_PEOPLE_F");
    expect(q).toContain("ORA-00942");
    expect(q).toContain("PER_ALL_PEOPLE_F: PERSON_ID");
    expect(s.copied).toEqual([]);
  });

  it("builds the question without opening or copying anything", async () => {
    const s = setup();
    const r = await s.handlers.buildQuestion(parts);
    expect(r).toEqual({ ok: true, value: ask });
    expect(s.opened).toEqual([]);
    expect(s.copied).toEqual([]);
  });

  it("sends the question as the person changed it", async () => {
    const s = setup();
    await s.handlers.askAssistant({ question: "Only this, please." });
    expect(new URL(s.opened[0] ?? "").searchParams.get("q")).toBe("Only this, please.");
  });

  it("never puts a value quoted by a database error in the question or the web address", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 500, body: faultWithValue }) });
    const failed = await s.handlers.runQuery(run);
    const message = failed.ok ? "" : failed.error.message;
    // The person still sees the whole error in the app.
    expect(message).toContain(ROW_VALUE);
    const built = await s.handlers.buildQuestion({ ...parts, error: message });
    const question = built.ok ? built.value.question : "";
    expect(question).toContain("ORA-01722: invalid number");
    expect(question).not.toContain(ROW_VALUE);
    await s.handlers.askAssistant({ question });
    expect(s.opened).toHaveLength(1);
    expect(decodeURIComponent(s.opened[0] ?? "")).not.toContain(ROW_VALUE);
  });

  it("sends nothing about the environment: no tenant, user name, password or environment name", async () => {
    const s = setup();
    await s.handlers.askAssistant(ask);
    const everything = decodeURIComponent(s.opened[0] ?? "");
    for (const secret of ["tenant.example.com", "test.user", "Dev", "/Custom/Test/Report.xdo"]) expect(everything).not.toContain(secret);
  });

  it("uses the saved provider, and copies the prompt when the site cannot be pre-filled", async () => {
    const s = setup();
    await s.handlers.saveAssistantSettings({ settings: { providerId: "gemini", customUrl: null, acknowledged: true } });
    const r = await s.handlers.askAssistant(ask);
    expect(r).toEqual({ ok: true, value: { providerName: "Gemini", copied: true, truncated: false } });
    expect(s.opened).toEqual(["https://gemini.google.com/app"]);
    expect(s.copied[0]).toContain("SELECT * FROM PER_ALL_PEOPLE_F");
  });

  it("uses a custom https address", async () => {
    const s = setup();
    await s.handlers.saveAssistantSettings({ settings: { providerId: "custom", customUrl: "https://example.com/ask?text={q}", acknowledged: true } });
    await s.handlers.askAssistant(ask);
    expect(new URL(s.opened[0] ?? "").host).toBe("example.com");
  });

  it("copies the full prompt and says so when the address version had to be cut", async () => {
    const s = setup();
    const r = await s.handlers.askAssistant({ question: buildQuestion({ sql: `SELECT ${"some_column, ".repeat(3000)} x FROM t`, error: null, schema: [] }) });
    expect(r.ok && r.value.truncated).toBe(true);
    expect(r.ok && r.value.copied).toBe(true);
    expect((s.copied[0] ?? "").length).toBeGreaterThan(30_000);
    expect(encodeURIComponent(s.opened[0] ?? "").length).toBeLessThan(20_000);
  });

  it("does not open anything when the copy fails but was needed", async () => {
    const s = setup({ clipboardFails: true });
    await s.handlers.saveAssistantSettings({ settings: { providerId: "gemini", customUrl: null, acknowledged: true } });
    const r = await s.handlers.askAssistant(ask);
    expect(!r.ok && r.error.kind).toBe("clipboard");
    expect(s.opened).toEqual([]);
  });

  it("reports a browser that cannot be opened without details", async () => {
    const s = setup({ openFails: true });
    const r = await s.handlers.askAssistant(ask);
    expect(!r.ok && r.error.kind).toBe("open");
    expect(JSON.stringify(r)).not.toContain("EACCES");
  });

  it("falls back to Claude when the saved file holds an unusable custom address, never an arbitrary one", async () => {
    const s = setup();
    // A hand-edited file cannot be saved through the handler, so write it straight to the store.
    await s.assistantStore.save({ providerId: "custom", customUrl: "http://evil.example/?q={q}", acknowledged: true });
    const r = await s.handlers.askAssistant(ask);
    expect(r.ok && r.value.providerName).toBe("Claude");
    expect(new URL(s.opened[0] ?? "").host).toBe("claude.ai");
  });

  it("saves and returns the settings", async () => {
    const s = setup();
    const first = await s.handlers.getAssistantSettings({});
    expect(first).toEqual({ ok: true, value: { providerId: "claude", customUrl: null, acknowledged: false } });
    const saved = await s.handlers.saveAssistantSettings({ settings: { providerId: "duckduckgo", customUrl: null, acknowledged: true } });
    expect(saved.ok).toBe(true);
    expect(await s.handlers.getAssistantSettings({})).toEqual({ ok: true, value: { providerId: "duckduckgo", customUrl: null, acknowledged: true } });
  });
});

describe("Browser sign-in", () => {
  const ssoEnv = env({ authMode: "sso", username: "" });
  const run = { requestId: "r1", environmentId: "env-dev", tabId: "tab-1", sql: "SELECT 1 FROM dual", binds: {} };

  it("creates the report only after signing in, never with the legacy sign-in, and returns its path", async () => {
    const ask = { requestId: "p1", environmentId: "env-dev", place: "custom" as const };
    const legacy = setup();
    expect(await legacy.handlers.publishReport(ask)).toMatchObject({ ok: false, error: { kind: "invalid" } });
    expect(legacy.requests).toEqual([]);

    const events: string[] = [];
    const s = setup({
      environment: { ...ssoEnv, reportPath: "" },
      diagnostics: (event, fields) => { events.push(`${event} ${JSON.stringify(fields)}`); },
      ssoRespond: (r) => Promise.resolve({ status: 200, body: r.url.endsWith("/servlet/catalog") ? '<input id="_sTkn" value="SECRETTOKEN">' : ROWS }),
    });
    expect(await s.handlers.publishReport(ask)).toMatchObject({ ok: false, error: { kind: "auth" } });
    expect(s.ssoRequests).toEqual([]);
    const early = await s.handlers.runQuery(run);
    expect(early.ok).toBe(false);
    await s.handlers.signIn({ environmentId: "env-dev" });
    expect(await s.handlers.runQuery(run)).toMatchObject({ ok: false, error: { message: expect.stringContaining("no report yet") as string } });
    expect(await s.handlers.publishReport(ask)).toMatchObject({ ok: true, value: { reportPath: "/Custom/SQL Sight/SQLSight_Report_v1.xdo" } });
    expect(events.join()).toContain("report.publish.end");
    expect(events.join()).not.toMatch(/SECRETTOKEN|Custom\//);
  });

  it("refuses to run before signing in, without sending anything", async () => {
    const s = setup({ environment: ssoEnv });
    const r = await s.handlers.runQuery(run);
    expect(!r.ok && r.error.kind).toBe("auth");
    expect(!r.ok && r.error.message).toContain("Sign in");
    expect(s.ssoRequests).toEqual([]);
    expect(s.requests).toEqual([]);
  });

  it("opens the window with the tenant, then queries through the session with no password or login header", async () => {
    const s = setup({ environment: ssoEnv, password: null });
    expect(await s.handlers.signIn({ environmentId: "env-dev" })).toEqual({ ok: true, value: null });
    expect(s.windows).toEqual([{ partition: "sso-1", tenantUrl: "https://tenant.example.com" }]);
    const r = await s.handlers.runQuery(run);
    expect(r.ok).toBe(true);
    expect(s.requests).toEqual([]);
    expect(s.ssoRequests).toHaveLength(1);
    const sent = s.ssoRequests[0];
    expect(sent?.headers).not.toHaveProperty("Authorization");
    expect(sent?.url).toBe("https://tenant.example.com/xmlpserver/Custom/Test/Report.xdo");
    expect(sent?.body).not.toMatch(/user|password/i);
  });

  it("reports signed in, then expired when the tenant answers with a login page, then asks again", async () => {
    const s = setup({ environment: ssoEnv, ssoRespond: () => Promise.resolve({ status: 200, body: "<!DOCTYPE html><html><head><title>Sign in</title></head></html>" }) });
    await s.handlers.signIn({ environmentId: "env-dev" });
    expect(await s.handlers.getSignInStatus({})).toEqual({ ok: true, value: { statuses: [{ environmentId: "env-dev", state: "unchecked" }] } });
    const r = await s.handlers.runQuery(run);
    expect(!r.ok && r.error.kind).toBe("auth");
    expect(!r.ok && r.error.message).toContain("Sign in again");
    expect(await s.handlers.getSignInStatus({})).toEqual({ ok: true, value: { statuses: [{ environmentId: "env-dev", state: "expired" }] } });
  });

  it("says signed in only after a request worked", async () => {
    const s = setup({ environment: ssoEnv, ssoRespond: () => Promise.resolve({ status: 200, body: ROWS }) });
    await s.handlers.signIn({ environmentId: "env-dev" });
    expect((await s.handlers.runQuery(run)).ok).toBe(true);
    expect(await s.handlers.getSignInStatus({})).toEqual({ ok: true, value: { statuses: [{ environmentId: "env-dev", state: "signed_in" }] } });
  });

  it("does not end the sign-in when only the report is refused", async () => {
    const s = setup({ environment: ssoEnv, ssoRespond: () => Promise.resolve({ status: 302, body: "", redirectPath: "/xmlpserver/deny.jsp" }) });
    await s.handlers.signIn({ environmentId: "env-dev" });
    const r = await s.handlers.runQuery(run);
    expect(!r.ok && r.error.kind).toBe("permission");
    expect(await s.handlers.getSignInStatus({})).toEqual({ ok: true, value: { statuses: [{ environmentId: "env-dev", state: "unchecked" }] } });
  });

  it.each([
    ["a redirect to the identity provider", { status: 302, body: "" }],
    ["an unauthorised answer", { status: 401, body: "" }],
  ])("treats %s as an expired sign-in", async (_name, response) => {
    const s = setup({ environment: ssoEnv, ssoRespond: () => Promise.resolve(response) });
    await s.handlers.signIn({ environmentId: "env-dev" });
    const r = await s.handlers.runQuery(run);
    expect(!r.ok && r.error.kind).toBe("auth");
  });

  it("passes a blocked or failed sign-in on as a plain message and stays signed out", async () => {
    const message = "The sign-in tried to go to idp.other.test, which is not on the allowed list.";
    const s = setup({ environment: ssoEnv, signInOutcome: { ok: false, kind: "blocked", message } });
    const r = await s.handlers.signIn({ environmentId: "env-dev" });
    expect(r).toEqual({ ok: false, error: { kind: "blocked", message } });
    expect(await s.handlers.getSignInStatus({})).toEqual({ ok: true, value: { statuses: [] } });
    expect(s.cleared).toEqual(["sso-1"]);
  });

  it("signs out: forgets the session and clears its cookies", async () => {
    const s = setup({ environment: ssoEnv });
    await s.handlers.signIn({ environmentId: "env-dev" });
    expect(await s.handlers.signOut({ environmentId: "env-dev" })).toEqual({ ok: true, value: null });
    expect(s.cleared).toEqual(["sso-1"]);
    expect((await s.handlers.getSignInStatus({})).ok).toBe(true);
    const r = await s.handlers.runQuery(run);
    expect(!r.ok && r.error.kind).toBe("auth");
  });

  it("clears the old session after a second sign-in succeeds", async () => {
    const s = setup({ environment: ssoEnv });
    await s.handlers.signIn({ environmentId: "env-dev" });
    await s.handlers.signIn({ environmentId: "env-dev" });
    expect(s.cleared).toEqual(["sso-1"]);
    await s.handlers.runQuery(run);
    expect(s.windows.map((w) => w.partition)).toEqual(["sso-1", "sso-2"]);
  });

  it("does not open a sign-in window for a password environment, or an unknown one", async () => {
    const s = setup();
    const r = await s.handlers.signIn({ environmentId: "env-dev" });
    expect(!r.ok && r.error.kind).toBe("invalid");
    expect(s.windows).toEqual([]);
    const missing = await s.handlers.signIn({ environmentId: "nope" });
    expect(!missing.ok && missing.error.kind).toBe("not_found");
  });

  it("does not let password environments touch the browser session", async () => {
    const s = setup();
    await s.handlers.runQuery(run);
    expect(s.requests).toHaveLength(1);
    expect(s.requests[0]?.headers["Authorization"]).toMatch(/^Basic /);
    expect(s.ssoRequests).toEqual([]);
  });
});

describe("column details and clearing the saved names", () => {
  const row = (cells: readonly (string | number)[]): string => `<ROW>${cells.map((c, i) => `<C${String(i)}>${String(c)}</C${String(i)}>`).join("")}</ROW>`;
  const answer = (rows: string): Promise<HttpResponse> => Promise.resolve({ status: 200, body: envelope(`<ROWSET>${rows}</ROWSET>`) });
  const sqlText = (body: string | null): string => decodeBase64Utf8(/<pub:item>([A-Za-z0-9+/=]{20,})<\/pub:item>/.exec(body ?? "")?.[1] ?? "") ?? "";

  it("returns each column's type and key, and the kind of object", async () => {
    const s = setup({
      respond: (r) => {
        const sql = sqlText(r.body);
        if (sql.includes("object_type")) return answer(row(["VIEW"]));
        if (sql.includes("all_constraints")) return answer(row(["PERSON_ID"]));
        return answer(row(["PERSON_ID", "NUMBER", 22, 18, 0]) + row(["NAME", "VARCHAR2", 30, "", ""]) + row(["odd name", "DATE", 7, "", ""]) + row(["CREATED", "DATE", 7, "", ""]));
      },
    });
    const r = await s.handlers.getColumnDetails({ requestId: "d1", environmentId: "env-dev", table: "per_all_people_f" });
    expect(r).toEqual({
      ok: true,
      value: {
        kind: "VIEW",
        columns: [
          { name: "PERSON_ID", dataType: "NUMBER(18)", key: true },
          { name: "NAME", dataType: "VARCHAR2(30)", key: false },
          { name: "CREATED", dataType: "DATE", key: false },
        ],
      },
    });
    expect(sqlText(s.requests[0]?.body ?? "")).toContain("table_name = 'PER_ALL_PEOPLE_F'");
  });

  it("still returns the columns when the kind and key cannot be read", async () => {
    let calls = 0;
    const s = setup({ respond: () => { calls += 1; return calls === 1 ? answer(row(["A", "DATE", 7, "", ""])) : Promise.resolve({ status: 500, body: "no" }); } });
    const r = await s.handlers.getColumnDetails({ requestId: "d1", environmentId: "env-dev", table: "T" });
    expect(r).toEqual({ ok: true, value: { kind: null, columns: [{ name: "A", dataType: "DATE", key: false }] } });
  });

  it("stops all its queries with one Stop", async () => {
    let calls = 0;
    const s = setup({ respond: (r) => { calls += 1; return calls === 1 ? answer(row(["A", "DATE", 7, "", ""])) : new Promise((_resolve, reject) => { r.signal.addEventListener("abort", () => { reject(new Error("aborted")); }); }); } });
    const asked = s.handlers.getColumnDetails({ requestId: "d1", environmentId: "env-dev", table: "T" });
    await vi.waitFor(() => { expect(calls).toBe(2); });
    await s.handlers.cancelQuery({ requestId: "d1" });
    expect(await asked).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    expect(calls).toBe(2);
  });

  it("fails when the columns cannot be read, and refuses an unknown environment", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 500, body: "no" }) });
    expect((await s.handlers.getColumnDetails({ requestId: "d1", environmentId: "env-dev", table: "T" })).ok).toBe(false);
    expect((await s.handlers.getColumnDetails({ requestId: "d2", environmentId: "nope", table: "T" })).ok).toBe(false);
    expect((await s.handlers.clearMetadata({ environmentId: "nope" })).ok).toBe(false);
  });

  it("records which names are views, and forgets everything when cleared", async () => {
    const s = setup({
      respond: (r) => (/LIKE 'PER/.test(sqlText(r.body)) ? answer(row(["PER_A", "TABLE"]) + row(["PER_V", "VIEW"]) + row(["PER_STRAY", "VIEW"])) : answer("")),
    });
    await s.handlers.saveMetadataSettings({ settings: { applications: DEFAULT_APPLICATIONS.map((a) => (a.id === "hcm" ? { ...a, prefixes: ["PER_"] } : a)) } });
    await s.handlers.refreshMetadata({ requestId: "rf1", environmentId: "env-dev", applicationId: "hcm" });
    const got = await s.handlers.getMetadata({ environmentId: "env-dev" });
    expect(got.ok && got.value.views).toEqual(["PER_STRAY", "PER_V"]);
    expect(await s.handlers.clearMetadata({ environmentId: "env-dev" })).toEqual({ ok: true, value: null });
    const after = await s.handlers.getMetadata({ environmentId: "env-dev" });
    expect(after.ok && after.value.tables).toEqual([]);
  });
});

describe("themes", () => {
  it("lists the custom themes found, none to start with", async () => {
    const s = setup();
    expect(await s.handlers.listThemes({})).toEqual({ ok: true, value: { themes: [] } });
  });
  it("opens the themes folder", async () => {
    const s = setup();
    expect(await s.handlers.openThemesFolder({})).toEqual({ ok: true, value: null });
  });
  it("sets the window colours", async () => {
    const s = setup();
    expect(await s.handlers.applyWindowColours({ titleBar: "#1F1F1F", symbols: "#FFFFFF" })).toEqual({ ok: true, value: null });
  });
});

describe("readClipboard", () => {
  it("returns the clipboard text", async () => {
    expect(await setup().handlers.readClipboard({})).toEqual({ ok: true, value: { text: "A1\nB2" } });
  });
  it("fails with a plain message when the clipboard cannot be read", async () => {
    const r = await setup({ clipboardFails: true }).handlers.readClipboard({});
    expect(r).toEqual({ ok: false, error: { kind: "clipboard", message: "The clipboard could not be read." } });
  });
});

const RELEASE_LIST = JSON.stringify([
  { tag_name: "v0.3.6-pre.7", html_url: "https://github.com/rydrg/sql-sight/releases/tag/v0.3.6-pre.7", draft: false, prerelease: true },
  { tag_name: "v0.3.6-pre.6", html_url: "https://github.com/rydrg/sql-sight/releases/tag/v0.3.6-pre.6", draft: false, prerelease: true },
  { tag_name: "v0.3.5", html_url: "https://github.com/rydrg/sql-sight/releases/tag/v0.3.5", draft: false, prerelease: false },
]);

describe("checkForUpdates", () => {
  it("asks only the fixed releases address and reports a newer release without its address", async () => {
    const s = setup({ releases: { status: 200, text: RELEASE_LIST } });
    expect(await s.handlers.checkForUpdates({})).toEqual({ ok: true, value: { status: "available", current: "0.3.6-pre.6", latest: "0.3.6-pre.7", prerelease: true } });
    expect(s.fetched).toEqual(["https://api.github.com/repos/rydrg/sql-sight/releases?per_page=30"]);
    expect(s.opened).toEqual([]);
  });
  it("says so when this is the newest version", async () => {
    const r = await setup({ releases: { status: 200, text: RELEASE_LIST }, appVersion: "0.3.6-pre.7" }).handlers.checkForUpdates({});
    expect(r).toEqual({ ok: true, value: { status: "up_to_date", current: "0.3.6-pre.7", latest: "0.3.6-pre.7", prerelease: true } });
  });
  it("opens the release page found by the check, and the list of releases before any check", async () => {
    const s = setup({ releases: { status: 200, text: RELEASE_LIST } });
    await s.handlers.openUpdatePage({});
    await s.handlers.checkForUpdates({});
    await s.handlers.openUpdatePage({});
    expect(s.opened).toEqual(["https://github.com/rydrg/sql-sight/releases", "https://github.com/rydrg/sql-sight/releases/tag/v0.3.6-pre.7"]);
  });
  it("fails with a plain message on a network error, an HTTP error or an unreadable answer, logging only the outcome", async () => {
    const events: string[] = [];
    const log = (event: string, fields?: Record<string, unknown>): void => { events.push(`${event}:${String(fields?.["outcome"])}`); };
    expect((await setup({ releases: "throws", diagnostics: log }).handlers.checkForUpdates({})).ok).toBe(false);
    expect((await setup({ releases: { status: 404, text: "{}" }, diagnostics: log }).handlers.checkForUpdates({})).ok).toBe(false);
    const bad = await setup({ releases: { status: 200, text: "<html>" }, diagnostics: log }).handlers.checkForUpdates({});
    expect(bad).toEqual({ ok: false, error: { kind: "update", message: "The list of releases was not in the expected form." } });
    expect(events).toEqual(["update.check:network_error", "update.check:http_error", "update.check:unreadable"]);
  });
  it("reports a plain failure when the browser cannot be opened", async () => {
    expect(await setup({ openFails: true }).handlers.openUpdatePage({})).toEqual({ ok: false, error: { kind: "open", message: "The browser could not be opened." } });
  });
});

describe("openGuide", () => {
  it("opens the fixed address of each guide in the browser", async () => {
    const s = setup();
    expect(await s.handlers.openGuide({ guide: "user_guide" })).toEqual({ ok: true, value: null });
    expect(await s.handlers.openGuide({ guide: "bi_publisher_setup" })).toEqual({ ok: true, value: null });
    expect(s.opened).toEqual(["https://github.com/rydrg/sql-sight/blob/main/docs/user-guide.md", "https://github.com/rydrg/sql-sight/blob/main/docs/bi-publisher-setup.md"]);
    expect(s.fetched).toEqual([]);
  });
  it("reports a plain failure when the browser cannot be opened", async () => {
    expect(await setup({ openFails: true }).handlers.openGuide({ guide: "user_guide" })).toEqual({ ok: false, error: { kind: "open", message: "The browser could not be opened." } });
  });
});

describe("recent files and the autosave folder", () => {
  it("clears the recent files list", async () => {
    const s = setup();
    s.files.files.set("C:\\q\\a.sql", "x");
    await s.handlers.openFile({ path: "C:\\q\\a.sql" });
    const before = await s.handlers.getWorkspace({});
    expect(before.ok && before.value.recent).toHaveLength(1);
    const after = await s.handlers.clearRecentFiles({});
    expect(after.ok && after.value.recent).toEqual([]);
    expect(s.files.files.get("C:\\q\\a.sql")).toBe("x");
  });
});

describe("result rows never reach the disk by themselves", () => {
  // Distinct values that appear only in the query results, never in the query, an error or a setting.
  const [ALPHA, BRAVO, CHARLIE] = ["ROWMARK-ALPHA-7731", "ROWMARK-BRAVO-9942", "ROWMARK-CHARLIE-1208"] as const;
  const MARKERS = [ALPHA, BRAVO, CHARLIE];
  const rows = `<ROWSET><QUERY1>q</QUERY1><ROW><A>${ALPHA}</A><B>${BRAVO}</B></ROW><ROW><A>${CHARLIE}</A><B>z</B></ROW></ROWSET>`;

  /** Everything the shell wrote through its file port, as one string, plus the history rows. */
  function everythingWritten(s: ReturnType<typeof setup>): string {
    return [...s.files.files.entries()].map(([path, text]) => `${path}\n${text}`).join("\n") + "\n" + JSON.stringify(s.store.rows) + "\n" + s.written.map((w) => String(w.data)).join("\n");
  }

  it("keeps rows out of every file after a run, a metadata load, saves and a session write", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 200, body: envelope(rows) }) });
    const ran = await s.handlers.runQuery({ ...run, sql: "select a, b from t" });
    // The rows did come back to the window: the test would pass for the wrong reason otherwise.
    expect(ran.ok && JSON.stringify(unpackResult(ran.value.packed).rows)).toContain(MARKERS[0]);
    await s.handlers.runQuery({ ...run, requestId: "r2", sql: "select a, b from t" });
    await s.handlers.writeAutosave({ docId: "t1", kind: "untitled", text: "select a, b from t" });
    await s.handlers.saveSession({ session: { schemaVersion: 1, activeTabId: "t1", tabs: [{ id: "t1", title: "Untitled-1", filePath: null, environmentId: "env-dev" }] } });
    await s.handlers.savePreferences({ preferences: { ...DEFAULT_PREFERENCES } });
    const written = everythingWritten(s);
    for (const marker of MARKERS) expect(written).not.toContain(marker);
    // And something was written, so the scan is looking at real output.
    expect(written).toContain("select a, b from t");
  });
  it("keeps rows out of the files when a run fails after rows arrived, and when it is truncated", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 200, body: envelope(rows) }) });
    await s.handlers.runQuery({ ...run, sql: "select a, b from t", rowLimit: 1 });
    const bad = setup({ respond: () => Promise.resolve({ status: 500, body: `<fault>${ALPHA}</fault>` }) });
    await bad.handlers.runQuery({ ...run, sql: "select a, b from t" });
    for (const marker of MARKERS) {
      expect(everythingWritten(s)).not.toContain(marker);
      expect(everythingWritten(bad)).not.toContain(marker);
    }
  });
  it("writes rows only when the person exports them", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 200, body: envelope(rows) }), chosenPath: "C:\\Users\\me\\out.csv" });
    const ran = await s.handlers.runQuery({ ...run, sql: "select a, b from t" });
    expect(ran.ok).toBe(true);
    expect(s.written).toHaveLength(0);
    if (!ran.ok) return;
    await s.handlers.exportResults({ resultId: ran.value.resultId, format: "csv", title: "a" });
    expect(s.written).toHaveLength(1);
    expect(textOf(s.written[0]?.data)).toContain(MARKERS[0]);
  });
});
