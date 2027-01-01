/** What the tests of the handlers share: every handler with fakes around it, and one run of a query. */

import type { CloseAnswer, MetadataProgress } from "../../src/core/ipc/contracts";
import { directWork } from "../../src/core/results/resultWork";
import type { DiagnosticSink } from "../../src/core/diagnostics/log";
import { createAssistantStore } from "../../src/shell/assistantStore";
import { createThemeStore } from "../../src/shell/themeStore";
import { createPreferencesStore } from "../../src/shell/preferencesStore";
import type { Preferences } from "../../src/core/preferences/preferences";
import { createMetadataStore } from "../../src/shell/metadataStore";
import { createSsoSessions } from "../../src/shell/ssoSessions";
import type { SignInOutcome } from "../../src/shell/ssoSessions";
import type { HttpRequest, HttpResponse, HttpTransport } from "../../src/core/bip/client";
import type { Environment } from "../../src/core/environments/environment";
import { createHistoryService } from "../../src/core/history/history";
import type { HistorySettings } from "../../src/core/history/history";
import { encodeUtf8Base64 } from "../../src/core/util/base64";
import { createHandlers } from "../../src/shell/handlers";
import type { HandlerDeps, SaveDialogOptions } from "../../src/shell/handlers";
import { createAutosaveStore } from "../../src/shell/autosaveStore";
import { createSessionStore } from "../../src/shell/sessionStore";
import { createFakeWorkspace } from "./fakeWorkspace";
import { createMemoryHistoryStore } from "./memoryHistory";
import { MemoryFs } from "./memoryFs";
import { EMPTY_WORKSPACE } from "../../src/core/workspace/workspace";

export const PASSWORD = "S3cret-Test-Value";
export const env = (over: Partial<Environment> = {}): Environment => ({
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
export const textOf = (data: string | Uint8Array | undefined): string => (data instanceof Uint8Array ? new TextDecoder("utf-8", { ignoreBOM: true }).decode(data) : (data ?? ""));
export const envelope = (xml: string): string =>
  `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body><r:runReportResponse xmlns:r="x"><r:runReportReturn><r:reportBytes>${encodeUtf8Base64(xml)}</r:reportBytes></r:runReportReturn></r:runReportResponse></soapenv:Body></soapenv:Envelope>`;
export const ROWS = "<ROWSET><QUERY1>q</QUERY1><ROW><A>1</A><B>x</B></ROW><ROW><A>2</A><B>y</B></ROW></ROWSET>";

export function setup(opts: { files?: MemoryFs; environment?: Environment; respond?: (r: HttpRequest) => Promise<HttpResponse>; password?: string | null; chosenPath?: string | null; openPath?: string | null; folderPath?: string | null; pinned?: readonly string[]; historyBroken?: boolean; settingsSaveFails?: boolean; clipboardFails?: boolean; openFails?: boolean; releases?: { status: number; text: string } | "throws"; appVersion?: string; writerFails?: boolean; signInOutcome?: SignInOutcome; ssoRespond?: (r: HttpRequest) => Promise<HttpResponse>; progress?: (p: MetadataProgress) => void; diagnostics?: DiagnosticSink } = {}) {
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
  const themeWatching: boolean[] = [];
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
    watchThemes: (on) => { themeWatching.push(on); },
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
  return { handlers: createHandlers(deps), openedFolders, savedPrefs, requests, files, store, written, dialogCalls, workspace, watched, savedSettings, opened, fetched, copied, assistantStore, sso, ssoRequests, windows, cleared, settingsWrites, closeAnswers, themeWatching };
}
export const run = { requestId: "r1", environmentId: "env-dev", tabId: "tab-1", sql: "select a, b from t", binds: {} };

/** An Oracle error that repeats a value of a row. The value must never leave the app. */
export const ROW_VALUE = "SYNTHETIC-ROW-VALUE";
export const faultWithValue = `<Envelope><Body><Fault><faultstring>ORA-01722: unable to convert string value containing ${ROW_VALUE} to a number: PERSON_NUMBER</faultstring></Fault></Body></Envelope>`;
