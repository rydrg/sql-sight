/**
 * What each IPC message does. This file holds no Electron code: everything it
 * touches (credentials, network, files, dialogs, history, the clock) comes in
 * through `HandlerDeps`, so the whole of it is tested with fakes.
 *
 * Every handler receives a request that has already passed its validator, returns
 * a typed result, and never throws for expected problems. Messages for people never
 * contain a password, header, tenant address or result row.
 */

import { LIMITS } from "../core/ipc/contracts";
import { decodeText, encodeText } from "../core/text/encoding";
import type { Decoded, TextEncoding } from "../core/text/encoding";
import type { MetadataProgress } from "../core/ipc/contracts";
import { COMMON_OBJECTS } from "../core/metadata/commonObjects";
import { commonColumnsOf } from "../core/metadata/commonColumns";
import { createBipClient } from "../core/bip/client";
import type { BipConnection, HttpTransport } from "../core/bip/client";
import { publishReport } from "../core/bip/publish";
import type { BipError } from "../core/bip/errors";
import { NO_DIAGNOSTICS } from "../core/diagnostics/log";
import type { DiagnosticFields, DiagnosticSink } from "../core/diagnostics/log";
import { sameServer } from "../core/sso/hosts";
import { unpackResult } from "../core/results/resultWork";
import type { PackedResult, ResultWork } from "../core/results/resultWork";
import type { Cell } from "../core/bip/rowset";
import { applyBinds } from "../core/binds/binds";
import type { Environment } from "../core/environments/environment";
import { exportFileName } from "../core/export/fileName";
import type { CloseAnswer, ColumnDetail, EnvironmentSummary, FileState, IpcApi, IpcFailure, IpcResult, StoragePaths, WorkspaceFile, WorkspaceView } from "../core/ipc/contracts";
import { normalizeWindowsPath, parentOf } from "../core/path/windowsPath";
import { clearRecent, isPathAllowed, noteFileUsed, pinFolder, unpinFolder } from "../core/workspace/workspace";
import type { Clock, HistoryService, HistorySettings } from "../core/history/history";
import { APPLICATION_IDS, COLUMNS_SQL, COLUMN_DETAILS_SQL, KEY_COLUMNS_SQL, OBJECT_KIND_SQL, formatDataType, hasPrefix, isUsableName, likePattern, PREFIX_SQL, COLUMN_BATCH_SIZE, bulkColumnsQuery, usableColumns, usableNames } from "../core/metadata/names";
import type { MetadataStore } from "./metadataStore";
import type { SsoSessions } from "./ssoSessions";
import { buildQuestion, fitForAddress, planLaunch } from "../core/assistant/assistant";
import type { AssistantStore } from "./assistantStore";
import type { PreferencesStore } from "./preferencesStore";
import type { ThemeStore } from "./themeStore";
import type { FileSystemPort } from "../core/storage/ports";
import type { StoreOutcome } from "./environmentStore";
import type { AutosaveStore, FileStamp } from "./autosaveStore";
import { ResultStore } from "./resultStore";
import type { WorkspaceStore } from "./workspaceStore";
import type { SessionStore } from "./sessionStore";
import { STORAGE_TARGETS } from "../core/ipc/contracts";
import { GUIDE_URLS } from "../core/guides";
import { RELEASES_API_URL, RELEASES_PAGE_URL, findUpdate } from "../core/updates/updates";
import type { Preferences } from "../core/preferences/preferences";

export interface SaveDialogOptions {
  readonly defaultName: string;
  /** Which kind of file, so the dialog can offer the right filter. */
  readonly kind: "csv" | "xlsx" | "sql";
}

export interface HandlerDeps {
  readonly environments: {
    list(): readonly Environment[];
    get(id: string): Environment | undefined;
    save(input: Omit<Environment, "id"> & { readonly id?: string }): Promise<StoreOutcome<Environment>>;
    remove(id: string): Promise<StoreOutcome<null>>;
    removeAll(): Promise<StoreOutcome<readonly Environment[]>>;
  };
  readonly credentials: {
    getPassword(environmentId: string): Promise<string | null>;
    setPassword(environmentId: string, password: string): Promise<void>;
    deletePassword(environmentId: string): Promise<boolean>;
    listIds(): Promise<readonly string[]>;
  };
  readonly transport: HttpTransport;
  /** What the person must know about the files that were read at the start, for example that settings came from a backup. */
  readonly startupNotes?: () => readonly string[];
  /** Reads replies and builds export files, away from this thread. */
  readonly work: ResultWork;
  /** Browser sign-in sessions, for environments that use them. */
  readonly sso: SsoSessions;
  /** Null when history could not be opened; the app then runs without it. */
  readonly history: HistoryService | null;
  /** Which AI assistant or search engine Ask AI opens. */
  readonly assistant: AssistantStore;
  /** Theme, editor text size, format indent and the environment new tabs start on. */
  readonly preferences: PreferencesStore;
  /** Custom themes kept as JSON files. */
  readonly themes: ThemeStore;
  /** Watch the themes folder, or stop watching it. */
  watchThemes(on: boolean): void;
  /** Records how sign-in and requests went, without secrets. Optional: no log when it is missing. */
  readonly diagnostics?: DiagnosticSink;
  /** Where the app keeps its files. Optional: Settings shows nothing when it is missing. */
  readonly storage?: StoragePaths;
  /** Called after preferences were saved, so the shell can act on them (for example, the diagnostic log switch). */
  readonly onPreferencesSaved?: (preferences: Preferences) => void;
  /** Opens a folder in the file explorer. */
  readonly openFolder: (path: string) => Promise<void>;
  /** Sets the colours of the window's own buttons. */
  /** Close the window as its X does. */
  readonly closeWindow: () => void;
  readonly setWindowColours: (titleBar: string, symbols: string) => void;
  /** Reads the release list when the person asks for an update check. The only network call that is not to the tenant. */
  readonly updates: {
    readonly currentVersion: string;
    fetchReleases(url: string, timeoutMs: number): Promise<{ readonly status: number; readonly text: string }>;
  };
  /** Opens a web address in the person's own browser. Only https addresses are ever passed. */
  readonly openExternal: (url: string) => Promise<void>;
  readonly clipboard: { writeText(text: string): Promise<void>; /** The text on the clipboard, or an empty string. */ readText(): Promise<string> };
  /** Table and column names per environment, and the autocomplete settings. */
  readonly metadata: MetadataStore;
  /** Saves the History settings so they survive a restart. */
  readonly historySettings: { save(settings: HistorySettings): Promise<boolean> };
  readonly files: FileSystemPort;
  /** Writes an export (text or binary). Used only for files the person chose in the save dialog. */
  readonly exportWriter: { write(path: string, data: string | Uint8Array): Promise<void> };
  readonly dialogs: {
    /** Shows the save dialog. Returns the chosen path, or null if cancelled. */
    chooseSavePath(options: SaveDialogOptions): Promise<string | null>;
    /** Shows the Open dialog for a .sql or .txt file. Returns the chosen path, or null if cancelled. */
    chooseOpenPath(): Promise<string | null>;
    /** Shows the folder picker. Returns the chosen folder, or null if cancelled. */
    chooseFolder(): Promise<string | null>;
  };
  readonly workspace: WorkspaceStore;
  /** Tells the window when a folder of an open file changes. */
  readonly watcher: { watchFolder(folder: string): void };
  /** Tells the window how far a metadata load has got. Counts only. */
  readonly progress?: (progress: MetadataProgress) => void;
  readonly autosave: AutosaveStore;
  readonly session: SessionStore;
  /** The window's answer when it was asked to save before closing. */
  readonly onReadyToClose?: (answer: CloseAnswer) => void;
  readonly clock: Clock;
  /** A new random, unguessable ID (for results). */
  readonly newId: () => string;
  /** A millisecond timer that only moves forward (for durations). */
  readonly nowMs: () => number;
}

/** The handlers have the same shape as the API the window sees. */
export type Handlers = IpcApi;

/** Files the editor may open or save by path. Everything else needs the dialog. */
export const EDITABLE_EXTENSIONS: readonly string[] = [".sql", ".txt"];
const METADATA_ROW_LIMIT = 100_000;
const MAX_FOLDER_FILES = 500;

const fail = (kind: string, message: string): { readonly ok: false; readonly error: IpcFailure } => ({ ok: false, error: { kind, message } });
const outsideFolders = fail("not_allowed", "SQL Sight cannot open this file from here. Use File, then Open.");
const succeed = <T>(value: T): IpcResult<T> => ({ ok: true, value });
const fromBip = (e: BipError): { readonly ok: false; readonly error: IpcFailure } => fail(e.kind, e.message);

/** What the log keeps of a failed query: its kind, and the ORA or HTTP code. Never the message: an Oracle error can quote a value from a row. */
function failureFields(e: BipError): DiagnosticFields {
  return { kind: e.kind, ...(e.kind === "database" ? { code: e.code } : {}), ...(e.kind === "http" ? { status: e.status } : {}) };
}

function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("\\") + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot).toLowerCase();
}

/** Add the extension when the chosen name lacks an allowed one, so a typo cannot save an odd file type. */
function withExtension(path: string, allowed: readonly string[], fallback: string): string {
  return allowed.includes(extensionOf(path)) ? path : `${path}${fallback}`;
}

function canonical(path: string): string | null {
  const n = normalizeWindowsPath(path);
  return n.ok && !n.isUnc ? n.path : null;
}

export function createHandlers(deps: HandlerDeps): Handlers {
  const results = new ResultStore();
  const inflight = new Map<string, AbortController>();
  /** Name-list refreshes in progress, by request ID. A refresh is many queries, so a cancel is also remembered between them. */
  const refreshing = new Map<string, { cancelled: boolean; readonly environmentId: string }>();
  /** The page of the release the last update check found. Kept in the shell: the window never supplies an address. */
  let updatePageUrl = RELEASES_PAGE_URL;

  /** How to reach an environment. `saved.missing` is set when there is no password for it. */
  const connectionOf = (env: Environment, saved: { missing: boolean }): Omit<BipConnection, "reportPath"> => ({
    tenantUrl: env.tenantUrl,
    username: env.username,
    auth: env.authMode === "sso" ? "session" : env.authMode,
    getPassword: async () => {
      const password = await deps.credentials.getPassword(env.id);
      if (password === null) {
        saved.missing = true;
        throw new Error("no saved password");
      }
      return password;
    },
  });

  /** Run SQL against an environment. Used by queries, the connection test and metadata. */
  async function execute(
    env: Environment,
    requestId: string,
    sql: string,
    maxRows: number,
    timeoutOverride?: number,
  ): Promise<{ readonly ok: true; readonly value: PackedResult; readonly durationMs: number } | { readonly ok: false; readonly error: BipError; readonly durationMs: number }> {
    const controller = new AbortController();
    inflight.set(requestId, controller);
    const started = deps.nowMs();
    try {
      // The timeout is a setting of the editor, the same for every environment.
      const timeoutSeconds = timeoutOverride ?? (await deps.preferences.load()).timeoutSeconds;
      const viaBrowser = env.authMode === "sso";
      const log = deps.diagnostics ?? NO_DIAGNOSTICS;
      log("query.start", { environmentId: env.id, authMode: env.authMode, signIn: viaBrowser ? (deps.sso.state(env.id) ?? "none") : "-", timeoutSeconds });
      if (viaBrowser && deps.sso.state(env.id) === null) {
        log("query.end", { environmentId: env.id, ok: false, kind: "auth", note: "not signed in" });
        return { ok: false, error: { kind: "auth", message: "You are not signed in. Sign in first: run a query, or open Settings, then Environments." }, durationMs: 0 };
      }
      if (env.reportPath === "") {
        return { ok: false, error: { kind: "config", message: "This environment has no report yet. Open Settings, then Environments, to create it or to enter its path." }, durationMs: 0 };
      }
      const saved = { missing: false };
      const client = createBipClient(viaBrowser ? deps.sso.transport(env.id) : deps.transport, { ...connectionOf(env, saved), reportPath: env.reportPath }, deps.work.read);
      const outcome = await client.runQuery({ sql, maxRows, timeoutMs: timeoutSeconds * 1000, signal: controller.signal });
      const durationMs = Math.max(0, Math.round(deps.nowMs() - started));
      log("query.end", outcome.ok ? { environmentId: env.id, ok: true, ms: durationMs } : { environmentId: env.id, ok: false, ...failureFields(outcome.error), ms: durationMs });
      if (viaBrowser && !outcome.ok && outcome.error.kind === "auth") deps.sso.markExpired(env.id);
      if (viaBrowser && outcome.ok) deps.sso.confirm(env.id);
      if (outcome.ok) return { ok: true, value: outcome.value, durationMs };
      // Nothing is wrong with the credential store: there is just no password in it, for example after the tenant address changed.
      const error: BipError = saved.missing ? { kind: "auth", message: "No password is saved for this environment. Enter it in Settings, then Environments." } : outcome.error;
      return { ok: false, error, durationMs };
    } finally {
      inflight.delete(requestId);
    }
  }

  /** The rows of a query for names: short lists that this file reads itself. */
  const rowsOf = (packed: PackedResult): readonly (readonly Cell[])[] => unpackResult(packed.bytes).rows;

  const HISTORY_UNAVAILABLE = "History could not be opened, so it is not available in this session.";
  /** Run a history action; a missing or failing database becomes a plain failure, never an exception. */
  function withHistory<T>(action: (history: HistoryService) => IpcResult<T>): IpcResult<T> {
    if (deps.history === null) return fail("history_unavailable", HISTORY_UNAVAILABLE);
    try {
      return action(deps.history);
    } catch {
      return fail("io", "The history database could not be read or changed.");
    }
  }

  function record(env: Environment, tabId: string, sql: string, rowCount: number | null, durationMs: number): void {
    try {
      deps.history?.record({ environmentId: env.id, tabId, sql, rowCount, durationMs });
    } catch {
      // History is a side feature: a locked or full database must never fail a query.
    }
  }

  /** An environment with a flag for whether its password is saved. A credential-store error counts as "not saved". */
  async function summarize(env: Environment): Promise<EnvironmentSummary> {
    const password = await deps.credentials.getPassword(env.id).catch(() => null);
    return { ...env, hasPassword: password !== null };
  }
  const credentialFailure = fail("credential_store", "Windows Credential Manager could not save or read the password. Try again.");

  // What the app last saw of each file, to notice changes made by other programs. Null: it was looked for and was not there. Keys ignore case.
  const baselines = new Map<string, FileStamp | null>();
  const key = (path: string): string => path.toLowerCase();

  const allowed = (path: string): boolean => isPathAllowed(deps.workspace.get(), path);

  async function remember(path: string): Promise<void> {
    const stat = await deps.files.stat(path).catch(() => null);
    if (stat === null) baselines.delete(key(path));
    else baselines.set(key(path), stat);
    // From now on a change in this file's folder is reported to the window as it happens.
    deps.watcher.watchFolder(parentOf(path));
  }

  async function compareToBaseline(path: string): Promise<FileState> {
    const before = baselines.get(key(path));
    if (before === undefined) return "unknown"; // never looked at
    const now = await deps.files.stat(path).catch(() => undefined);
    if (now === undefined) return "unknown";
    // A file that was already known to be missing did not change.
    if (now === null) return before === null ? "unchanged" : "deleted";
    if (before === null) return "modified";
    return now.mtimeMs === before.mtimeMs && now.size === before.size ? "unchanged" : "modified";
  }

  /**
   * Did the file change since these edits were made (for example while the app was closed)? If so, the older version
   * becomes the one to compare with, so Save asks first and the file stays flagged until the person decides.
   */
  async function changedSince(docId: string, text: string): Promise<boolean> {
    const source = await deps.autosave.source(docId);
    if (source === null || !allowed(source.path)) return false;
    const now = await deps.files.stat(source.path).catch(() => null);
    if (now === null) return false;
    if (source.file !== null && now.mtimeMs === source.file.mtimeMs && now.size === source.file.size) return false;
    const disk = await readDocument(source.path).catch(() => null);
    if (disk === null || (disk.ok && disk.text === text)) return false;
    baselines.set(key(source.path), source.file);
    return true;
  }

  // The encoding of each file that was read, so Save keeps it.
  const encodings = new Map<string, TextEncoding>();
  /** A file as text. Null: it is not there. */
  async function readDocument(path: string): Promise<Decoded | { readonly ok: false; readonly tooLarge: true } | null> {
    const stat = await deps.files.stat(path);
    if (stat !== null && stat.size > LIMITS.fileTextChars) return { ok: false, tooLarge: true };
    const bytes = await deps.files.readBytes(path);
    if (bytes === null) return null;
    const decoded = decodeText(bytes);
    if (decoded.ok) encodings.set(key(path), decoded.encoding);
    return decoded;
  }

  async function readAndRemember(path: string): Promise<IpcResult<{ readonly text: string }>> {
    try {
      const read = await readDocument(path);
      if (read === null) {
        baselines.set(key(path), null);
        return fail("not_found", "The file no longer exists.");
      }
      if (!read.ok) {
        return "tooLarge" in read
          ? fail("too_large", "This file is too large. SQL Sight opens files of 5 MB or less.")
          : fail("encoding", "SQL Sight cannot read the characters of this file. Save it as UTF-8 in a different editor. Then open it again.");
      }
      await remember(path);
      return succeed({ text: read.text });
    } catch {
      return fail("io", "The file could not be read.");
    }
  }

  const baseName = (path: string): string => path.slice(path.lastIndexOf("\\") + 1);
  const asFile = (path: string): WorkspaceFile => ({ path, name: baseName(path) });

  async function buildWorkspaceView(): Promise<WorkspaceView> {
    const settings = deps.workspace.get();
    const pinned = await Promise.all(
      settings.pinnedFolders.map(async (folder) => {
        const entries = await deps.files.listDir(folder).catch(() => null);
        if (entries === null) return { path: folder, available: false, files: [] as WorkspaceFile[] };
        const files = entries
          .filter((e) => e.isFile && EDITABLE_EXTENSIONS.includes(extensionOf(e.name)))
          .map((e) => e.name)
          .sort((x, y) => x.localeCompare(y, undefined, { sensitivity: "base" }))
          .slice(0, MAX_FOLDER_FILES)
          .map((name) => canonical(`${folder.replace(/\\$/, "")}\\${name}`))
          .filter((p): p is string => p !== null && parentOf(p).toLowerCase() === folder.replace(/\\$/, "").toLowerCase())
          .map(asFile);
        return { path: folder, available: true, files };
      }),
    );
    return { pinned, recent: settings.recentFiles.map(asFile) };
  }

  const unknownEnvironment = fail("not_found", "That environment no longer exists. Choose another one.");
  const duplicate = fail("duplicate_request", "That request is already running.");

  return {
    async runQuery(request) {
      const env = deps.environments.get(request.environmentId);
      if (env === undefined) return unknownEnvironment;
      if (inflight.has(request.requestId)) return duplicate;
      const bound = applyBinds(request.sql, request.binds);
      if (!bound.ok) return fail("binds", bound.problems.map((p) => p.message).join(" "));

      const rowLimit = request.rowLimit ?? (await deps.preferences.load()).rowLimit;
      const outcome = await execute(env, request.requestId, bound.sql, rowLimit, request.timeoutSeconds);
      if (!outcome.ok) {
        // Nothing reached the database for these two, so they are not history.
        if (outcome.error.kind !== "validation" && outcome.error.kind !== "config") {
          record(env, request.tabId, request.sql, null, outcome.durationMs);
        }
        return fromBip(outcome.error);
      }
      // History keeps the SQL as typed, with :name placeholders, not the values that were filled in.
      record(env, request.tabId, request.sql, outcome.value.rowCount, outcome.durationMs);
      const resultId = deps.newId();
      const droppedResults = results.put(request.tabId, resultId, { result: outcome.value, environment: { id: env.id, name: env.name, type: env.type } });
      return succeed({ resultId, packed: outcome.value.bytes, durationMs: outcome.durationMs, droppedResults });
    },

    cancelQuery(request) {
      inflight.get(request.requestId)?.abort();
      const refresh = refreshing.get(request.requestId);
      if (refresh !== undefined) refresh.cancelled = true;
      return Promise.resolve(succeed(null));
    },

    async testConnection(request) {
      const env = deps.environments.get(request.environmentId);
      if (env === undefined) return unknownEnvironment;
      if (inflight.has(request.requestId)) return duplicate;
      const outcome = await execute(env, request.requestId, "SELECT 1 AS ok FROM dual", 1);
      return outcome.ok ? succeed({ durationMs: outcome.durationMs }) : fromBip(outcome.error);
    },

    // UNVERIFIED against a real tenant: the dictionary views a Fusion account can read through the proxy are not yet confirmed.
    async loadMetadata(request) {
      const env = deps.environments.get(request.environmentId);
      if (env === undefined) return unknownEnvironment;
      if (inflight.has(request.requestId)) return duplicate;
      const built =
        request.scope === "tables"
          ? applyBinds("SELECT object_name FROM all_objects WHERE object_type IN ('TABLE', 'VIEW') ORDER BY object_name", {})
          : applyBinds("SELECT column_name FROM all_tab_columns WHERE table_name = :t ORDER BY column_id", {
              t: { type: "text", value: (request.table ?? "").toUpperCase() },
            });
      if (!built.ok) return fail("binds", "The table name could not be used.");
      const outcome = await execute(env, request.requestId, built.sql, METADATA_ROW_LIMIT);
      if (!outcome.ok) return fromBip(outcome.error);
      const names = rowsOf(outcome.value).map((row) => row[0]).filter((v): v is string => v !== null && v !== undefined);
      return succeed({ names });
    },

    async getMetadata(request) {
      try {
        const loaded = await deps.metadata.loadApplications(request.environmentId);
        const applications = APPLICATION_IDS.map((id) => {
          const cache = loaded.find((a) => a.id === id);
          return { id, loadedAt: cache?.loadedAt ?? null, count: cache?.tables.length ?? 0 };
        });
        return succeed({ applications, tables: usableNames(loaded.flatMap((a) => a.tables)), views: usableNames(loaded.flatMap((a) => a.views ?? [])), columnTables: await deps.metadata.columnTableCount(request.environmentId) });
      } catch {
        return fail("io", "The saved table names could not be read.");
      }
    },

    async refreshMetadata(request) {
      const env = deps.environments.get(request.environmentId);
      if (env === undefined) return unknownEnvironment;
      if (inflight.has(request.requestId) || refreshing.has(request.requestId)) return duplicate;
      if ([...refreshing.values()].some((r) => r.environmentId === env.id)) return fail("busy", "Table names for this environment are already being loaded.");
      const state = { cancelled: false, environmentId: env.id };
      // Read through a function: a stop can arrive while a query is running, which the compiler cannot see.
      const stopped = (): boolean => state.cancelled;
      refreshing.set(request.requestId, state);
      try {
        const settings = await deps.metadata.loadSettings();
        const application = settings.applications.find((a) => a.id === request.applicationId);
        if (application === undefined || application.prefixes.length === 0) return fail("no_prefixes", "This application has no prefixes. Add some in the Prefix column, then load again.");
        const collected: unknown[] = [];
        const viewNames: unknown[] = [];
        let incomplete = false;
        // One query per prefix, so a slow or large one cannot fail the whole load.
        let prefixesDone = 0;
        for (const prefix of application.prefixes) {
          if (stopped()) return fail("cancelled", "Loading the table names was stopped.");
          deps.progress?.({ requestId: request.requestId, phase: "names", done: prefixesDone, total: application.prefixes.length });
          prefixesDone += 1;
          const built = applyBinds(PREFIX_SQL, { p: { type: "text", value: likePattern(prefix) } });
          if (!built.ok) return fail("binds", "The table list query could not be built.");
          const outcome = await execute(env, request.requestId, built.sql, METADATA_ROW_LIMIT);
          if (!outcome.ok) return stopped() ? fail("cancelled", "Loading the table names was stopped.") : fromBip(outcome.error);
          if (outcome.value.truncated) incomplete = true;
          for (const row of rowsOf(outcome.value)) {
            collected.push(row[0]);
            if (typeof row[1] === "string" && row[1].toUpperCase() === "VIEW") viewNames.push(row[0]);
          }
        }
        const tables = usableNames(collected).filter((name) => hasPrefix(name, application.prefixes));
        const inTables = new Set(tables);
        const views = usableNames(viewNames).filter((name) => inTables.has(name));
        const loadedAt = deps.clock.nowIso();
        // A load that cannot be saved is reported, so the person is not told it worked.
        const saved = await deps.metadata.saveApplication(env.id, { id: application.id, loadedAt, tables, views }).catch(() => false);
        if (!saved) return fail("io", "The table names were loaded but could not be saved on this computer.");
        // The columns of every table and view just loaded, the commonly used ones first, so they work offline.
        const common = new Set(COMMON_OBJECTS);
        const wanted = [...tables.filter((name) => common.has(name)), ...tables.filter((name) => !common.has(name))];
        let found: { table: string; columns: string[] }[] = [];
        let columnTables = 0;
        let cancelled = false;
        const flush = async (): Promise<void> => {
          if (found.length === 0) return;
          const stored = await deps.metadata.saveColumnsMany(env.id, found).catch(() => false);
          if (stored) columnTables += found.length;
          found = [];
        };
        for (let from = 0; from < wanted.length; from += COLUMN_BATCH_SIZE) {
          if (stopped()) {
            cancelled = true;
            break;
          }
          deps.progress?.({ requestId: request.requestId, phase: "columns", done: from, total: wanted.length });
          const query = bulkColumnsQuery(wanted.slice(from, from + COLUMN_BATCH_SIZE));
          const built = applyBinds(query.sql, query.binds);
          if (!built.ok) break;
          const outcome = await execute(env, request.requestId, built.sql, METADATA_ROW_LIMIT);
          if (!outcome.ok) {
            // The names are saved already; a failure here only means the columns load when each table is first opened.
            if (stopped()) cancelled = true;
            break;
          }
          const byTable = new Map<string, string[]>();
          for (const row of rowsOf(outcome.value)) {
            const table = row[0];
            const column = row[1];
            if (typeof table !== "string" || typeof column !== "string") continue;
            byTable.set(table, [...(byTable.get(table) ?? []), column]);
          }
          // Rows come ordered by table, so when the row limit cut the answer the last table may be partial: leave it for later.
          if (outcome.value.truncated) {
            incomplete = true;
            const last = [...byTable.keys()].pop();
            if (last !== undefined) byTable.delete(last);
          }
          for (const [table, columns] of byTable) found.push({ table, columns });
          // Save as it goes, so a long sync that is stopped keeps what it has.
          if ((from / COLUMN_BATCH_SIZE) % 10 === 9) await flush();
        }
        await flush();
        if (cancelled) return fail("cancelled", "You stopped the update. The names are saved. Some columns can be missing.");
        return succeed({ loadedAt, tableCount: tables.length, incomplete, columnTables });
      } finally {
        refreshing.delete(request.requestId);
      }
    },

    async getColumns(request) {
      const env = deps.environments.get(request.environmentId);
      if (env === undefined) return unknownEnvironment;
      const table = request.table.toUpperCase();
      const cached = await deps.metadata.loadColumns(env.id, table).catch(() => null);
      if (cached !== null) return succeed({ names: cached });
      // The columns that ship with the app, until a sync replaces them with the tenant's own.
      const shipped = commonColumnsOf(table);
      if (shipped !== null) return succeed({ names: shipped });
      if (inflight.has(request.requestId)) return duplicate;
      const built = applyBinds(COLUMNS_SQL, { t: { type: "text", value: table } });
      if (!built.ok) return fail("binds", "The table name could not be used.");
      const outcome = await execute(env, request.requestId, built.sql, METADATA_ROW_LIMIT);
      if (!outcome.ok) return fromBip(outcome.error);
      const names = usableColumns(rowsOf(outcome.value).map((row) => row[0]));
      // An unknown table has no columns; that is not worth remembering.
      if (names.length > 0) await deps.metadata.saveColumns(env.id, table, names).catch(() => false);
      return succeed({ names });
    },

    // UNVERIFIED against a real tenant: reading column types and keys through the proxy report is not yet confirmed.
    async getColumnDetails(request) {
      const env = deps.environments.get(request.environmentId);
      if (env === undefined) return unknownEnvironment;
      if (inflight.has(request.requestId)) return duplicate;
      const table = request.table.toUpperCase();
      const bind = { t: { type: "text", value: table } } as const;
      const columnsSql = applyBinds(COLUMN_DETAILS_SQL, bind);
      const kindSql = applyBinds(OBJECT_KIND_SQL, bind);
      const keySql = applyBinds(KEY_COLUMNS_SQL, bind);
      if (!columnsSql.ok || !kindSql.ok || !keySql.ok) return fail("binds", "The table name could not be used.");
      const columns = await execute(env, request.requestId, columnsSql.sql, METADATA_ROW_LIMIT);
      if (!columns.ok) return fromBip(columns.error);
      // The kind and the key are extras: when they cannot be read, the columns are still shown.
      const kindOutcome = await execute(env, request.requestId, kindSql.sql, 5);
      if (!kindOutcome.ok && kindOutcome.error.kind === "cancelled") return fromBip(kindOutcome.error);
      const keyOutcome = await execute(env, request.requestId, keySql.sql, METADATA_ROW_LIMIT);
      if (!keyOutcome.ok && keyOutcome.error.kind === "cancelled") return fromBip(keyOutcome.error);
      const kindText = kindOutcome.ok ? rowsOf(kindOutcome.value)[0]?.[0] : undefined;
      const kind = typeof kindText === "string" && kindText.toUpperCase() === "VIEW" ? "VIEW" : typeof kindText === "string" && kindText.toUpperCase() === "TABLE" ? "TABLE" : null;
      const keyed = new Set(keyOutcome.ok ? rowsOf(keyOutcome.value).map((row) => row[0]) : []);
      const seen = new Set<string>();
      const details: ColumnDetail[] = [];
      for (const row of rowsOf(columns.value)) {
        const name = row[0];
        if (typeof name !== "string" || !isUsableName(name) || seen.has(name)) continue;
        seen.add(name);
        details.push({ name, dataType: formatDataType(row[1], row[2], row[3], row[4]), key: keyed.has(name) });
      }
      return succeed({ kind, columns: details });
    },

    async clearMetadata(request) {
      const known = deps.environments.get(request.environmentId);
      if (known === undefined) return unknownEnvironment;
      await deps.metadata.clear(known.id).catch(() => undefined);
      return succeed(null);
    },

    async listThemes() {
      return succeed(await deps.themes.list().catch(() => ({ themes: [], rejected: [] })));
    },

    async deleteTheme({ id }) {
      const removed = await deps.themes.remove(id).catch(() => null);
      if (removed === null) return fail("io", "The theme file could not be deleted.");
      return removed ? succeed(null) : fail("io", "That custom theme is no longer in the themes folder.");
    },

    async watchThemes({ on }) {
      if (on) await deps.themes.ensureFolder().catch(() => undefined);
      deps.watchThemes(on);
      return succeed(null);
    },

    async checkForUpdates() {
      const log = deps.diagnostics ?? NO_DIAGNOSTICS;
      const tried = (outcome: string, extra: Record<string, string | number | boolean> = {}): void => {
        log("update.check", { outcome, ...extra });
      };
      try {
        const response = await deps.updates.fetchReleases(RELEASES_API_URL, 15_000);
        if (response.status !== 200) {
          tried("http_error", { status: response.status });
          return fail("update", "The list of releases could not be read. Try again later, or open the releases page.");
        }
        const found = findUpdate(deps.updates.currentVersion, response.text);
        if (!found.ok) {
          tried("unreadable");
          return fail("update", found.message);
        }
        updatePageUrl = found.value.url;
        tried(found.value.status);
        const { status, current, latest, prerelease } = found.value;
        return succeed({ status, current, latest, prerelease });
      } catch {
        tried("network_error");
        return fail("update", "GitHub could not be reached. Check the connection and try again.");
      }
    },

    async openUpdatePage() {
      try {
        // Only an address under the project's releases is ever opened.
        await deps.openExternal(updatePageUrl.startsWith(`${RELEASES_PAGE_URL}/`) || updatePageUrl === RELEASES_PAGE_URL ? updatePageUrl : RELEASES_PAGE_URL);
        return succeed(null);
      } catch {
        return fail("open", "The browser could not be opened.");
      }
    },

    async openGuide({ guide }) {
      try {
        await deps.openExternal(GUIDE_URLS[guide]);
        return succeed(null);
      } catch {
        return fail("open", "The browser could not be opened.");
      }
    },

    async readClipboard() {
      try {
        return succeed({ text: (await deps.clipboard.readText()).slice(0, 1_000_000) });
      } catch {
        return fail("clipboard", "The clipboard could not be read.");
      }
    },

    getStoragePaths() {
      return Promise.resolve(deps.storage === undefined ? fail("unavailable", "The storage locations are not available.") : succeed({ ...deps.storage, autosave: deps.autosave.root() }));
    },

    async openStorageFolder(request) {
      const paths = deps.storage;
      if (paths === undefined || !STORAGE_TARGETS.includes(request.target)) return fail("unavailable", "That folder is not available.");
      const folder = paths[request.target];
      try {
        await deps.openFolder(folder);
        return succeed(null);
      } catch {
        return fail("io", "That folder could not be opened. It may not exist yet.");
      }
    },

    async openThemesFolder() {
      try {
        await deps.themes.ensureFolder();
        await deps.openFolder(deps.themes.folder);
        return succeed(null);
      } catch {
        return fail("io", "The themes folder could not be opened.");
      }
    },

    exitApp() {
      deps.closeWindow();
      return Promise.resolve(succeed(null));
    },

    applyWindowColours(request) {
      deps.setWindowColours(request.titleBar, request.symbols);
      return Promise.resolve(succeed(null));
    },

    async getPreferences() {
      return succeed(await deps.preferences.load());
    },

    async savePreferences(request) {
      const saved = await deps.preferences.save(request.preferences).catch(() => false);
      if (saved) deps.onPreferencesSaved?.(request.preferences);
      return saved ? succeed(request.preferences) : fail("io", "The preferences could not be saved.");
    },

    async getAssistantSettings() {
      return succeed(await deps.assistant.load());
    },

    async saveAssistantSettings(request) {
      const saved = await deps.assistant.save(request.settings).catch(() => false);
      return saved ? succeed(request.settings) : fail("io", "The Ask AI settings could not be saved.");
    },

    buildQuestion(request) {
      return Promise.resolve(succeed({ question: buildQuestion({ sql: request.sql, error: request.error, schema: request.schema }) }));
    },

    // The person has read this question, and may have changed it. The address still comes only from the settings.
    async askAssistant(request) {
      const settings = await deps.assistant.load();
      const prompt = fitForAddress(request.question);
      const plan = planLaunch(settings, prompt);
      if (!plan.ok) return fail("invalid", plan.message);
      // Only a web address the person's settings allow is ever opened, and only over https.
      if (!plan.value.url.startsWith("https://")) return fail("invalid", "That address cannot be opened.");
      if (plan.value.needsCopy) {
        try {
          await deps.clipboard.writeText(prompt.full);
        } catch {
          return fail("clipboard", "The question could not be copied, so nothing was opened. Try again.");
        }
      }
      try {
        await deps.openExternal(plan.value.url);
      } catch {
        return fail("open", "Your browser could not be opened.");
      }
      return succeed({ providerName: plan.value.providerName, copied: plan.value.needsCopy, truncated: prompt.truncated });
    },

    async getMetadataSettings() {
      return succeed(await deps.metadata.loadSettings());
    },

    async saveMetadataSettings(request) {
      const saved = await deps.metadata.saveSettings(request.settings).catch(() => false);
      return saved ? succeed(request.settings) : fail("io", "The settings could not be saved.");
    },

    async exportResults(request) {
      const stored = results.get(request.resultId);
      if (stored === undefined) return fail("not_found", "This result is no longer available. Run the query again. Then export it.");
      // A filtered or sorted view exports just those rows, in that order. Positions outside the result are refused.
      const total = stored.result.rowCount;
      if (request.rowOrder?.some((i) => i >= total) === true) return fail("invalid_rows", "The result changed. Run the query again. Then export it.");
      const rowCount = request.rowOrder?.length ?? total;
      const extension = request.format === "csv" ? ".csv" : ".xlsx";
      // What is logged about an export: where it came from and how big it was. Never the rows, the file name or its folder.
      const log = deps.diagnostics ?? NO_DIAGNOSTICS;
      const about = { environmentId: stored.environment.id, environmentType: stored.environment.type, format: request.format, rows: rowCount, filtered: request.rowOrder !== undefined };
      // Named after the environment that supplied the rows: the tab may show another one by now.
      const defaultName = exportFileName(request.title, stored.environment.type, new Date(deps.clock.nowIso()), request.format);
      const chosen = await deps.dialogs.chooseSavePath({ defaultName, kind: request.format });
      if (chosen === null) {
        log("export.cancelled", about);
        return succeed({ saved: false, fileName: null, notice: null });
      }
      const path = canonical(chosen);
      if (path === null) {
        log("export.end", { ...about, ok: false, kind: "invalid_path" });
        return fail("invalid_path", "That location cannot be used. Choose a folder on a local drive.");
      }
      const target = withExtension(path, [extension], extension);

      const isProd = stored.environment.type === "prod";
      const info: readonly (readonly [string, string])[] | undefined =
        isProd && request.format === "xlsx"
          ? [
              ["Environment", stored.environment.name],
              ["Environment type", "Prod"],
              ["Exported at (UTC)", deps.clock.nowIso()],
              ["Rows", String(rowCount)],
              ...(request.rowOrder === undefined ? [] : ([["Rows in the full result", String(total)]] as const)),
              ["Truncated by row limit", stored.result.truncated ? "Yes" : "No"],
            ]
          : undefined;
      const built = await deps.work.buildExport({
        bytes: stored.result.bytes,
        format: request.format,
        ...(request.rowOrder === undefined ? {} : { rowOrder: request.rowOrder }),
        ...(request.delimiter === undefined ? {} : { delimiter: request.delimiter }),
        // A byte-order mark by default, so Excel reads accents and other non-ASCII text correctly.
        bom: request.bom ?? true,
        ...(info === undefined ? {} : { info }),
      });
      if (!built.ok) {
        log("export.end", { ...about, ok: false, kind: built.code });
        return fail(built.code, built.message);
      }
      try {
        await deps.exportWriter.write(target, built.bytes);
      } catch {
        log("export.end", { ...about, ok: false, kind: "io" });
        return fail("io", "The file could not be written. Check that the folder exists and is not read-only.");
      }
      log("export.end", { ...about, ok: true, bytes: built.bytes.length });
      const fileName = target.slice(target.lastIndexOf("\\") + 1);
      const notice = isProd ? `This file contains data from Prod ("${stored.environment.name}"). Keep it safe.` : null;
      return succeed({ saved: true, fileName, notice });
    },

    async readFile(request) {
      if (!EDITABLE_EXTENSIONS.includes(extensionOf(request.path))) {
        return fail("not_allowed", "Only .sql and .txt files can be opened here.");
      }
      if (!allowed(request.path)) return outsideFolders;
      return readAndRemember(request.path);
    },

    async clearRecentFiles() {
      await deps.workspace.update(clearRecent);
      return succeed(await buildWorkspaceView());
    },

    async openFile(request) {
      let path = request.path;
      if (path === null) {
        const chosen = await deps.dialogs.chooseOpenPath();
        if (chosen === null) return succeed({ opened: null });
        path = canonical(chosen);
        if (path === null) return fail("invalid_path", "That location cannot be used. Choose a file on a local drive.");
        if (!EDITABLE_EXTENSIONS.includes(extensionOf(path))) return fail("not_allowed", "Only .sql and .txt files can be opened here.");
        // The person picked this file, so its folder is trusted from now on.
        const picked = path;
        await deps.workspace.update((w) => noteFileUsed(w, picked));
      } else {
        if (!EDITABLE_EXTENSIONS.includes(extensionOf(path))) return fail("not_allowed", "Only .sql and .txt files can be opened here.");
        if (!allowed(path)) return outsideFolders;
      }
      const file = path;
      const read = await readAndRemember(file);
      if (!read.ok) return read;
      await deps.workspace.update((w) => noteFileUsed(w, file));
      return succeed({ opened: { path: file, text: read.value.text } });
    },

    async saveFile(request) {
      let path: string;
      if (request.path === null) {
        const chosen = await deps.dialogs.chooseSavePath({ defaultName: request.suggestedName ?? "query.sql", kind: "sql" });
        if (chosen === null) return succeed({ path: null });
        const clean = canonical(chosen);
        if (clean === null) return fail("invalid_path", "That location cannot be used. Choose a folder on a local drive.");
        path = withExtension(clean, EDITABLE_EXTENSIONS, ".sql");
      } else {
        if (!EDITABLE_EXTENSIONS.includes(extensionOf(request.path))) {
          return fail("not_allowed", "Only .sql and .txt files can be saved here.");
        }
        if (!allowed(request.path)) return outsideFolders;
        path = request.path;
        // A file whose text was never read is never replaced, whatever the window asks.
        if (!baselines.has(key(path)) && (await deps.files.stat(path).catch(() => undefined)) !== null) {
          return fail("not_read", "SQL Sight did not read this file, so it cannot replace it. Read the file again, or use Save as.");
        }
        // A file that changed or vanished since the app last read it is never overwritten by accident.
        if (request.overwriteExternal !== true) {
          const state = await compareToBaseline(path);
          if (state === "modified") return fail("external_change", "Another program changed this file. Reload it, or save your version.");
          if (state === "deleted") return fail("external_change", "The file was deleted or moved outside SQL Sight. Choose Save to put it back, or Save As to use another name.");
        }
      }
      // Write beside the file, then rename, so a crash never leaves a half-written query file.
      const temp = `${path}.sqlsight-tmp`;
      try {
        // A file keeps its encoding. A new file, also one that replaces another through Save as, is UTF-8.
        const encoding = request.path === null ? "utf8" : (encodings.get(key(path)) ?? "utf8");
        await deps.files.writeTextSynced(temp, encoding === "utf8" ? request.text : encodeText(request.text, encoding));
        await deps.files.rename(temp, path);
      } catch {
        await deps.files.remove(temp).catch(() => undefined);
        return fail("io", "The file could not be saved. Check that the folder exists and is not read-only.");
      }
      if (request.path === null) encodings.set(key(path), "utf8");
      await remember(path);
      await deps.workspace.update((w) => noteFileUsed(w, path));
      return succeed({ path });
    },

    async checkFiles(request) {
      const states: { path: string; state: FileState }[] = [];
      for (const path of request.paths) states.push({ path, state: allowed(path) ? await compareToBaseline(path) : "unknown" });
      return succeed({ states });
    },

    async acceptFile({ path }) {
      if (!allowed(path)) return outsideFolders;
      // A file whose text was never read stays protected.
      if (!baselines.has(key(path))) return fail("not_read", "SQL Sight did not read this file, so it cannot replace it. Read the file again, or use Save as.");
      try {
        baselines.set(key(path), await deps.files.stat(path));
        return succeed(null);
      } catch {
        return fail("io", "SQL Sight could not check the file. Try again.");
      }
    },

    async getWorkspace() {
      return succeed(await buildWorkspaceView());
    },

    async pinFolder() {
      const chosen = await deps.dialogs.chooseFolder();
      if (chosen !== null) {
        const folder = canonical(chosen);
        if (folder === null) return fail("invalid_path", "That location cannot be used. Choose a folder on a local drive.");
        await deps.workspace.update((w) => pinFolder(w, folder));
      }
      return succeed(await buildWorkspaceView());
    },

    async unpinFolder(request) {
      await deps.workspace.update((w) => unpinFolder(w, request.path));
      return succeed(await buildWorkspaceView());
    },

    getHistory(request) {
      return Promise.resolve(withHistory((history) => {
        const found = history.list({ limit: request.limit, offset: request.offset, ...(request.environmentId === undefined ? {} : { environmentId: request.environmentId }), ...(request.tabId === undefined ? {} : { tabId: request.tabId }), ...(request.text === undefined ? {} : { text: request.text }) });
        return found.ok ? succeed({ entries: found.value }) : fail("invalid", found.error.message);
      }));
    },

    deleteHistoryEntry(request) {
      return Promise.resolve(withHistory((history) => {
        history.remove(request.id);
        return succeed(null);
      }));
    },

    closeTab(request) {
      results.dropTab(request.tabId);
      return this.deleteTabHistory(request);
    },

    deleteTabHistory(request) {
      return Promise.resolve(withHistory((history) => {
        history.removeTab(request.tabId);
        return succeed(null);
      }));
    },

    clearHistory() {
      return Promise.resolve(withHistory((history) => {
        history.clear();
        return succeed(null);
      }));
    },

    getHistorySettings() {
      return Promise.resolve(withHistory((history) => succeed(history.getSettings())));
    },

    async saveHistorySettings(request) {
      if (deps.history === null) return fail("history_unavailable", HISTORY_UNAVAILABLE);
      let applied: ReturnType<HistoryService["updateSettings"]>;
      try {
        applied = deps.history.updateSettings(request.settings);
      } catch {
        return fail("io", "The history database could not be updated.");
      }
      if (!applied.ok) return fail("invalid", applied.error.message);
      const saved = await deps.historySettings.save(applied.value);
      return saved ? succeed(applied.value) : fail("io", "The history settings could not be saved.");
    },

    async writeAutosave(request) {
      try {
        // The date and size recorded are those of the version the edits were made from, not those of the file as it is now.
        const source = request.filePath === undefined ? undefined : { path: request.filePath, file: baselines.get(key(request.filePath)) ?? null };
        await deps.autosave.write(request.kind, request.docId, request.text, source);
        return succeed(null);
      } catch {
        return fail("io", "The autosave copy could not be written.");
      }
    },

    async readAutosave(request) {
      try {
        const text = await deps.autosave.read(request.kind, request.docId);
        return succeed({ text, fileChanged: text !== null && request.kind === "edit" && (await changedSince(request.docId, text)) });
      } catch {
        return fail("io", "The autosave copy could not be read.");
      }
    },

    async clearAutosave(request) {
      try {
        await deps.autosave.clear(request.docId);
        return succeed(null);
      } catch {
        return fail("io", "The autosave copy could not be removed.");
      }
    },

    async listAutosaves() {
      try {
        return succeed({ copies: await deps.autosave.list() });
      } catch {
        return fail("io", "The autosave copies could not be listed.");
      }
    },

    readyToClose(request) {
      deps.onReadyToClose?.(request.answer);
      return Promise.resolve(succeed(null));
    },

    async listEnvironments() {
      return succeed({ environments: await Promise.all(deps.environments.list().map(summarize)) });
    },

    async saveEnvironment(request) {
      const before = request.environment.id === undefined ? undefined : deps.environments.get(request.environment.id);
      // A saved password belongs to the server it was typed for. It is removed before the new address is saved,
      // so there is no moment at which it could be sent to another server.
      let removed: string | null = null;
      if (before !== undefined && !sameServer(before.tenantUrl, request.environment.tenantUrl)) {
        try {
          removed = await deps.credentials.getPassword(before.id);
          if (removed !== null) await deps.credentials.deletePassword(before.id);
        } catch {
          return fail("credential_store", "The tenant address was not changed, because the saved password could not be removed from Windows Credential Manager. Try again.");
        }
      }
      const saved = await deps.environments.save(request.environment);
      // Nothing was saved, so the old address still applies and gets its password back.
      if (!saved.ok && before !== undefined && removed !== null) await deps.credentials.setPassword(before.id, removed).catch(() => undefined);
      // A different tenant, or sign-in method means the old sign-in no longer applies.
      if (saved.ok && before !== undefined) {
        const after = saved.value;
        if (before.authMode !== after.authMode || before.tenantUrl !== after.tenantUrl) {
          await deps.sso.signOut(after.id);
        }
      }
      return saved.ok ? succeed({ environment: await summarize(saved.value) }) : fail(saved.kind, saved.message);
    },

    async deleteEnvironment(request) {
      const removed = await deps.environments.remove(request.environmentId);
      if (!removed.ok) return fail(removed.kind, removed.message);
      await deps.sso.signOut(request.environmentId);
      // The environment is gone either way; a leftover credential is removed if possible.
      await deps.credentials.deletePassword(request.environmentId).catch(() => false);
      await deps.metadata.clear(request.environmentId).catch(() => undefined);
      return succeed(null);
    },

    async deleteAllEnvironments() {
      const removed = await deps.environments.removeAll();
      if (!removed.ok) return fail(removed.kind, removed.message);
      for (const { id } of removed.value) {
        await deps.sso.signOut(id);
        await deps.metadata.clear(id).catch(() => undefined);
      }
      // Every password of SQL Sight, also those that other copies of the app saved.
      let saved: readonly string[];
      try {
        saved = await deps.credentials.listIds();
      } catch {
        return fail("credential_store", "SQL Sight deleted the environments. It could not delete the passwords from Windows Credential Manager. Try again.");
      }
      let passwordsLeft = 0;
      for (const id of saved) await deps.credentials.deletePassword(id).catch(() => { passwordsLeft += 1; });
      (deps.diagnostics ?? NO_DIAGNOSTICS)("environments.deleted_all", { environments: removed.value.length, passwords: saved.length - passwordsLeft, passwordsLeft });
      return succeed({ environments: removed.value.length, passwords: saved.length - passwordsLeft, passwordsLeft });
    },

    getSignInStatus() {
      return Promise.resolve(succeed({ statuses: deps.sso.states() }));
    },

    async publishReport(request) {
      const env = deps.environments.get(request.environmentId);
      if (env === undefined) return unknownEnvironment;
      if (env.authMode === "password") return fail("invalid", "SQL Sight creates the report with Basic Auth or browser sign-in (SSO), not with Basic Auth (legacy).");
      const viaBrowser = env.authMode === "sso";
      if (viaBrowser && deps.sso.state(env.id) === null) return fail("auth", "You are not signed in. Sign in first.");
      const log = deps.diagnostics ?? NO_DIAGNOSTICS;
      const about = { environmentId: env.id, environmentType: env.type, place: request.place };
      log("report.publish", about);
      const controller = new AbortController();
      inflight.set(request.requestId, controller);
      try {
        const saved = { missing: false };

        const outcome = await publishReport(viaBrowser ? deps.sso.transport(env.id) : deps.transport, connectionOf(env, saved), request.place, controller.signal);
        log("report.publish.end", outcome.ok ? { ...about, ok: true } : { ...about, ok: false, ...failureFields(outcome.error) });
        if (!outcome.ok) {
          if (viaBrowser && outcome.error.kind === "auth") deps.sso.markExpired(env.id);
          return saved.missing ? fail("auth", "No password is saved for this environment. Enter it first.") : fromBip(outcome.error);
        }
        if (viaBrowser) deps.sso.confirm(env.id);
        return succeed({ reportPath: outcome.value.reportPath });
      } finally {
        inflight.delete(request.requestId);
      }
    },

    async signIn(request) {
      const env = deps.environments.get(request.environmentId);
      if (env === undefined) return unknownEnvironment;
      if (env.authMode !== "sso") return fail("invalid", "This environment signs in with a password, not the browser.");
      (deps.diagnostics ?? NO_DIAGNOSTICS)("signin.requested", { environmentId: env.id });
      const outcome = await deps.sso.signIn({ id: env.id, tenantUrl: env.tenantUrl });
      return outcome.ok ? succeed(null) : fail(outcome.kind, outcome.message);
    },

    async signOut(request) {
      await deps.sso.signOut(request.environmentId);
      return succeed(null);
    },

    async setPassword(request) {
      if (deps.environments.get(request.environmentId) === undefined) return unknownEnvironment;
      try {
        await deps.credentials.setPassword(request.environmentId, request.password);
        return succeed(null);
      } catch {
        return credentialFailure;
      }
    },

    async clearPassword(request) {
      if (deps.environments.get(request.environmentId) === undefined) return unknownEnvironment;
      try {
        await deps.credentials.deletePassword(request.environmentId);
        return succeed(null);
      } catch {
        return credentialFailure;
      }
    },

    getStartupNotes() {
      return Promise.resolve(succeed({ notes: deps.startupNotes?.() ?? [] }));
    },

    async getSession() {
      const r = await deps.session.load();
      return r.ok ? succeed(r.value) : fail("session", r.message);
    },

    async saveSession(request) {
      const r = await deps.session.save(request.session);
      return r.ok ? succeed(null) : fail("session", r.message);
    },
  };
}
