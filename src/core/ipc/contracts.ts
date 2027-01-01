/**
 * The messages between the window (UI) and the privileged side (shell). Each
 * message is defined once here: its channel name, the exact shape of the request,
 * and a validator the privileged side runs on whatever the window sends.
 *
 * Design rules that keep the window unprivileged:
 * - The window never sends a tenant URL, a user name or a password. It names an
 *   environment by ID and the shell looks the rest up.
 * - The window never sends a path to export to. The shell opens the save dialog.
 * - Query results stay in the shell; exports refer to them by `resultId`.
 * - Paths that do arrive are canonicalised here, and the shell still checks them
 *   against the folders it allows.
 */

import type { BindValue } from "../binds/binds";
import { MAX_TEXT_BIND_CHARS } from "../binds/binds";
import type { CsvDelimiter } from "../export/csv";
import type { Environment } from "../environments/environment";
import { AUTH_MODES, validateEnvironmentInput } from "../environments/environment";
import { MAX_HISTORY_ENTRIES, MAX_PAGE_SIZE, MAX_RETENTION_DAYS } from "../history/history";
import type { HistoryEntry, HistorySettings } from "../history/history";
import { validateAssistantSettings } from "../assistant/assistant";
import { ROW_LIMIT_RANGE, TIMEOUT_SECONDS_RANGE, validatePreferences } from "../preferences/preferences";
import { THEME_ID } from "../themes/theme";
import type { Theme } from "../themes/theme";
import type { Preferences } from "../preferences/preferences";
import type { AssistantSettings, TableColumns } from "../assistant/assistant";
import { APPLICATION_IDS, validateMetadataSettings } from "../metadata/names";
import type { ApplicationId, MetadataSettings } from "../metadata/names";
import { normalizeWindowsPath } from "../path/windowsPath";
import { invalidField, ObjectReader, readRequest } from "./reader";
import type { IpcValidation } from "./reader";
import { GUIDE_IDS, type GuideId } from "../guides";

/** Channel names. The shell registers a handler for each; the preload exposes one function for each. */
export const IPC_CHANNELS = {
  runQuery: "sqlsight:runQuery",
  cancelQuery: "sqlsight:cancelQuery",
  testConnection: "sqlsight:testConnection",
  loadMetadata: "sqlsight:loadMetadata",
  exportResults: "sqlsight:exportResults",
  readFile: "sqlsight:readFile",
  saveFile: "sqlsight:saveFile",
  getStartupNotes: "sqlsight:getStartupNotes",
  getSession: "sqlsight:getSession",
  saveSession: "sqlsight:saveSession",
  listEnvironments: "sqlsight:listEnvironments",
  saveEnvironment: "sqlsight:saveEnvironment",
  deleteEnvironment: "sqlsight:deleteEnvironment",
  deleteAllEnvironments: "sqlsight:deleteAllEnvironments",
  setPassword: "sqlsight:setPassword",
  clearPassword: "sqlsight:clearPassword",
  getWorkspace: "sqlsight:getWorkspace",
  pinFolder: "sqlsight:pinFolder",
  unpinFolder: "sqlsight:unpinFolder",
  clearRecentFiles: "sqlsight:clearRecentFiles",
  openFile: "sqlsight:openFile",
  checkFiles: "sqlsight:checkFiles",
  acceptFile: "sqlsight:acceptFile",
  writeAutosave: "sqlsight:writeAutosave",
  readAutosave: "sqlsight:readAutosave",
  clearAutosave: "sqlsight:clearAutosave",
  listAutosaves: "sqlsight:listAutosaves",
  readyToClose: "sqlsight:readyToClose",
  getHistory: "sqlsight:getHistory",
  deleteHistoryEntry: "sqlsight:deleteHistoryEntry",
  deleteTabHistory: "sqlsight:deleteTabHistory",
  closeTab: "sqlsight:closeTab",
  clearHistory: "sqlsight:clearHistory",
  getHistorySettings: "sqlsight:getHistorySettings",
  saveHistorySettings: "sqlsight:saveHistorySettings",
  getMetadata: "sqlsight:getMetadata",
  refreshMetadata: "sqlsight:refreshMetadata",
  getColumns: "sqlsight:getColumns",
  listThemes: "sqlsight:listThemes",
  openThemesFolder: "sqlsight:openThemesFolder",
  watchThemes: "sqlsight:watchThemes",
  deleteTheme: "sqlsight:deleteTheme",
  exitApp: "sqlsight:exitApp",
  getStoragePaths: "sqlsight:getStoragePaths",
  readClipboard: "sqlsight:readClipboard",
  checkForUpdates: "sqlsight:checkForUpdates",
  openUpdatePage: "sqlsight:openUpdatePage",
  openGuide: "sqlsight:openGuide",
  openStorageFolder: "sqlsight:openStorageFolder",
  applyWindowColours: "sqlsight:applyWindowColours",
  getColumnDetails: "sqlsight:getColumnDetails",
  clearMetadata: "sqlsight:clearMetadata",
  getMetadataSettings: "sqlsight:getMetadataSettings",
  saveMetadataSettings: "sqlsight:saveMetadataSettings",
  getAssistantSettings: "sqlsight:getAssistantSettings",
  saveAssistantSettings: "sqlsight:saveAssistantSettings",
  buildQuestion: "sqlsight:buildQuestion",
  askAssistant: "sqlsight:askAssistant",
  getPreferences: "sqlsight:getPreferences",
  savePreferences: "sqlsight:savePreferences",
  getSignInStatus: "sqlsight:getSignInStatus",
  publishReport: "sqlsight:publishReport",
  signIn: "sqlsight:signIn",
  signOut: "sqlsight:signOut",
} as const;

export type IpcChannelName = keyof typeof IPC_CHANNELS;

/**
 * The one message the shell sends on its own: "some open file's folder changed".
 * It carries no data. The window answers by calling checkFiles, which is the
 * authority on what changed.
 */
export const FILES_CHANGED_EVENT = "sqlsight:filesChanged";
/** Something changed in the themes folder while it is watched. It carries no data. */
export const THEMES_CHANGED_EVENT = "sqlsight:themesChanged";

/** The shell also reports how far a metadata load has got. It carries counts only, never names or queries. */
export const METADATA_PROGRESS_EVENT = "sqlsight:metadataProgress";
export interface MetadataProgress {
  /** The refreshMetadata request this belongs to. */
  readonly requestId: string;
  readonly phase: "names" | "columns";
  readonly done: number;
  readonly total: number;
}

/** The window is closing: save all text now, then call readyToClose. It carries true when there is time to ask the person about changed files. */
export const BEFORE_CLOSE_EVENT = "sqlsight:beforeClose";

/** The listener the preload adds beside the request functions. It hands the callback nothing and returns a way to stop listening. */
export interface EventApi {
  onFilesChanged(callback: () => void): () => void;
  onThemesChanged(callback: () => void): () => void;
  onMetadataProgress(callback: (progress: MetadataProgress) => void): () => void;
  onBeforeClose(callback: (mayAsk: boolean) => void): () => void;
}

export const LIMITS = {
  idChars: 64,
  sqlChars: 200_000,
  maxBinds: 100,
  fileTextChars: 5_000_000,
  pathChars: 520,
  fileNameChars: 100,
  titleChars: 120,
  maxTabs: 100,
  maxExportRows: 1_000_000,
  passwordChars: 1000,
  /** An Ask AI question: a query of the largest size, column names, and what the person adds. */
  questionChars: 400_000,
} as const;

// ---- Request shapes -------------------------------------------------------

export interface RunQueryRequest {
  /** Chosen by the window; used to cancel and to match the answer. */
  readonly requestId: string;
  readonly environmentId: string;
  /** The tab running the query, so its history can be kept apart and removed when the tab closes. */
  readonly tabId: string;
  /** The SQL as typed, with :name placeholders. Binds are applied and the SQL is validated in the shell. */
  readonly sql: string;
  readonly binds: Readonly<Record<string, BindValue>>;
  /** For this run only: a row limit that replaces the one in Settings > Editor. */
  readonly rowLimit?: number;
  /** For this run only: a timeout in seconds that replaces the one in Settings > Editor. */
  readonly timeoutSeconds?: number;
}
export interface CancelQueryRequest {
  readonly requestId: string;
}
export interface TestConnectionRequest {
  readonly requestId: string;
  readonly environmentId: string;
}
export interface LoadMetadataRequest {
  readonly requestId: string;
  readonly environmentId: string;
  readonly scope: "tables" | "columns";
  /** Required for "columns": the table whose columns to list. */
  readonly table?: string;
}
export interface ExportResultsRequest {
  readonly resultId: string;
  readonly format: "csv" | "xlsx";
  readonly delimiter?: CsvDelimiter;
  readonly bom?: boolean;
  /** The tab's name. The shell builds the default file name from it and from the environment the rows came from. */
  readonly title: string;
  /**
   * Which rows to export, and in what order: zero-based positions in the stored
   * result. Used for a filtered or sorted view. Leave out to export every row.
   */
  readonly rowOrder?: readonly number[];
}
export interface ReadFileRequest {
  /** Canonical absolute path. The shell only reads files it is allowed to open. */
  readonly path: string;
}
export interface SaveFileRequest {
  /** Canonical absolute path, or null for Save As (the shell shows the dialog). */
  readonly path: string | null;
  readonly text: string;
  readonly suggestedName?: string;
  /** Save over a file that changed or disappeared outside the app. Only after the person confirmed. */
  readonly overwriteExternal?: boolean;
}
export type GetSessionRequest = Record<string, never>;
export interface SessionTab {
  readonly id: string;
  readonly title: string;
  readonly filePath: string | null;
  readonly environmentId: string | null;
  /** Where the cursor and scroll were, so the tab opens where it was left. Absent in older session files. */
  readonly view?: TabView;
}
/** Cursor line and column (from 1) and how far the editor was scrolled, in pixels. Positions only, never text. */
export interface TabView {
  readonly line: number;
  readonly column: number;
  readonly scrollTop: number;
}
export interface SessionState {
  readonly schemaVersion: 1;
  readonly activeTabId: string | null;
  readonly tabs: readonly SessionTab[];
}
export interface SaveSessionRequest {
  readonly session: SessionState;
}

/** An environment as the window sees it: its settings, never its password, plus whether one is saved. */
export interface EnvironmentSummary extends Environment {
  readonly hasPassword: boolean;
}
export type ListEnvironmentsRequest = Record<string, never>;
export interface SaveEnvironmentRequest {
  /** The environment's settings. Leave `id` out to create one; include it to change that environment. */
  readonly environment: Omit<Environment, "id"> & { readonly id?: string };
}
export interface DeleteEnvironmentRequest {
  readonly environmentId: string;
}
/** The one message that carries a password. The shell stores it in Windows Credential Manager and never echoes it back. */
export interface SetPasswordRequest {
  readonly environmentId: string;
  readonly password: string;
}
export interface ClearPasswordRequest {
  readonly environmentId: string;
}

export type GetWorkspaceRequest = Record<string, never>;
export type PinFolderRequest = Record<string, never>;
export interface UnpinFolderRequest {
  readonly path: string;
}
export interface OpenFileRequest {
  /** Canonical path of a file in a pinned or trusted folder, or null to show the Open dialog. */
  readonly path: string | null;
}
export interface CheckFilesRequest {
  readonly paths: readonly string[];
}
/** The person keeps the text of the tab. The file as it is now becomes the version that later checks compare with. */
export interface AcceptFileRequest {
  readonly path: string;
}
export type AutosaveKindName = "untitled" | "edit";
export interface WriteAutosaveRequest {
  readonly docId: string;
  readonly kind: AutosaveKindName;
  readonly text: string;
  /** For "edit": the file the edits belong to. It is recorded beside the copy and never written to. */
  readonly filePath?: string;
}
export interface ReadAutosaveRequest {
  readonly docId: string;
  readonly kind: AutosaveKindName;
}
export interface ClearAutosaveRequest {
  readonly docId: string;
}
/** One autosave copy on the disk. */
export interface AutosaveCopyInfo {
  readonly docId: string;
  readonly kind: AutosaveKindName;
  /** The file the edits belong to, or null when there is none or it is not known. */
  readonly path: string | null;
}
/**
 * saved: all text is written, close now. failed: some unsaved text could not be written. waiting: the person
 * is asked about changed files, and another answer follows. cancelled: the person wants to stay.
 */
export const CLOSE_ANSWERS = ["saved", "failed", "waiting", "cancelled"] as const;
export type CloseAnswer = (typeof CLOSE_ANSWERS)[number];
export interface ReadyToCloseRequest {
  readonly answer: CloseAnswer;
}

/** The folders the window may ask to have opened. It names one; the shell knows the path. */
export const STORAGE_TARGETS = ["data", "autosave", "metadata", "logs", "themes"] as const;
export type StorageTarget = (typeof STORAGE_TARGETS)[number];

/** Where the app keeps its files, for showing in Settings. */
export interface StoragePaths {
  readonly data: string;
  /** Untitled tabs and unsaved edits to saved files. */
  readonly autosave: string;
  /** Table and column names loaded from the tenant. */
  readonly metadata: string;
  /** The history database file. */
  readonly history: string;
  readonly logs: string;
  readonly themes: string;
}

export interface GetHistoryRequest {
  readonly environmentId?: string;
  /** Only the queries this tab ran. */
  readonly tabId?: string;
  /** Text to find inside the saved queries (case-insensitive). */
  readonly text?: string;
  readonly limit: number;
  readonly offset: number;
}
export interface DeleteHistoryEntryRequest {
  readonly id: number;
}
/** Remove everything a tab ran, for when the tab is closed. */
export interface DeleteTabHistoryRequest {
  readonly tabId: string;
}
/** The tab is gone: forget its history and its result. */
export interface CloseTabRequest {
  readonly tabId: string;
}
export type ClearHistoryRequest = Record<string, never>;
export type GetHistorySettingsRequest = Record<string, never>;
export interface SaveHistorySettingsRequest {
  readonly settings: HistorySettings;
}

export interface GetMetadataRequest {
  readonly environmentId: string;
}
export interface RefreshMetadataRequest {
  readonly requestId: string;
  readonly environmentId: string;
  /** Which application's names to load (its prefixes come from the metadata settings). */
  readonly applicationId: ApplicationId;
}
export interface GetColumnsRequest {
  readonly requestId: string;
  readonly environmentId: string;
  readonly table: string;
}
export interface ColumnDetail {
  readonly name: string;
  /** For example VARCHAR2(30) or NUMBER(18,2). */
  readonly dataType: string;
  readonly key: boolean;
}
export type GetMetadataSettingsRequest = Record<string, never>;
export interface SaveMetadataSettingsRequest {
  readonly settings: MetadataSettings;
}

export type GetSignInStatusRequest = Record<string, never>;
export interface SignInRequest {
  readonly environmentId: string;
}
export interface SignOutRequest {
  readonly environmentId: string;
}
/** Browser sign-in state of one environment. Signed out is the same as having no entry. */
/** `unchecked`: the sign-in window closed, and no request has shown yet that the sign-in works. */
export type SignInState = "unchecked" | "signed_in" | "expired";
export interface SignInStatusEntry {
  readonly environmentId: string;
  readonly state: SignInState;
}

export type GetPreferencesRequest = Record<string, never>;
export interface SavePreferencesRequest {
  readonly preferences: Preferences;
}

export type GetAssistantSettingsRequest = Record<string, never>;
export interface SaveAssistantSettingsRequest {
  readonly settings: AssistantSettings;
}
/** What Ask AI may send: the query, the last error and column names. Nothing else can be added. */
/** What the shell builds the Ask AI question from. Nothing is opened yet. */
export interface BuildQuestionRequest {
  readonly sql: string;
  readonly error: string | null;
  readonly schema: readonly TableColumns[];
}
/** The question as the person saw and maybe changed it. The shell picks the address. */
export interface AskAssistantRequest {
  readonly question: string;
}

export interface IpcRequests {
  readonly runQuery: RunQueryRequest;
  readonly cancelQuery: CancelQueryRequest;
  readonly testConnection: TestConnectionRequest;
  readonly loadMetadata: LoadMetadataRequest;
  readonly exportResults: ExportResultsRequest;
  readonly readFile: ReadFileRequest;
  readonly saveFile: SaveFileRequest;
  readonly getStartupNotes: Readonly<Record<string, never>>;
  readonly getSession: GetSessionRequest;
  readonly saveSession: SaveSessionRequest;
  readonly listEnvironments: ListEnvironmentsRequest;
  readonly saveEnvironment: SaveEnvironmentRequest;
  readonly deleteEnvironment: DeleteEnvironmentRequest;
  readonly deleteAllEnvironments: Record<string, never>;
  readonly setPassword: SetPasswordRequest;
  readonly clearPassword: ClearPasswordRequest;
  readonly getWorkspace: GetWorkspaceRequest;
  readonly pinFolder: PinFolderRequest;
  readonly unpinFolder: UnpinFolderRequest;
  readonly clearRecentFiles: Record<string, never>;
  readonly openFile: OpenFileRequest;
  readonly checkFiles: CheckFilesRequest;
  readonly acceptFile: AcceptFileRequest;
  readonly writeAutosave: WriteAutosaveRequest;
  readonly readAutosave: ReadAutosaveRequest;
  readonly clearAutosave: ClearAutosaveRequest;
  readonly listAutosaves: Record<string, never>;
  readonly readyToClose: ReadyToCloseRequest;
  readonly getHistory: GetHistoryRequest;
  readonly deleteHistoryEntry: DeleteHistoryEntryRequest;
  readonly deleteTabHistory: DeleteTabHistoryRequest;
  readonly closeTab: CloseTabRequest;
  readonly clearHistory: ClearHistoryRequest;
  readonly getHistorySettings: GetHistorySettingsRequest;
  readonly saveHistorySettings: SaveHistorySettingsRequest;
  readonly getMetadata: GetMetadataRequest;
  readonly refreshMetadata: RefreshMetadataRequest;
  readonly getColumns: GetColumnsRequest;
  readonly listThemes: Record<string, never>;
  readonly openThemesFolder: Record<string, never>;
  readonly watchThemes: { readonly on: boolean };
  readonly deleteTheme: { readonly id: string };
  readonly exitApp: Record<string, never>;
  readonly getStoragePaths: Record<string, never>;
  readonly readClipboard: Record<string, never>;
  readonly checkForUpdates: Record<string, never>;
  readonly openUpdatePage: Record<string, never>;
  readonly openGuide: { readonly guide: GuideId };
  readonly openStorageFolder: { readonly target: StorageTarget };
  readonly applyWindowColours: { readonly titleBar: string; readonly symbols: string };
  readonly getColumnDetails: GetColumnsRequest;
  readonly clearMetadata: GetMetadataRequest;
  readonly getMetadataSettings: GetMetadataSettingsRequest;
  readonly saveMetadataSettings: SaveMetadataSettingsRequest;
  readonly getSignInStatus: GetSignInStatusRequest;
  readonly publishReport: PublishReportRequest;
  readonly signIn: SignInRequest;
  readonly signOut: SignOutRequest;
  readonly getAssistantSettings: GetAssistantSettingsRequest;
  readonly saveAssistantSettings: SaveAssistantSettingsRequest;
  readonly buildQuestion: BuildQuestionRequest;
  readonly askAssistant: AskAssistantRequest;
  readonly getPreferences: GetPreferencesRequest;
  readonly savePreferences: SavePreferencesRequest;
}

/** The shell picks the folder. `cancelQuery` with the same ID stops it. */
export interface PublishReportRequest {
  readonly requestId: string;
  readonly environmentId: string;
  readonly place: "my_folders" | "custom";
}

// ---- Response shapes ------------------------------------------------------

export interface IpcFailure {
  readonly kind: string;
  /** Plain-language text for the person. Never contains secrets, headers or result rows. */
  readonly message: string;
}
export type IpcResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: IpcFailure };

export interface WorkspaceFile {
  readonly path: string;
  readonly name: string;
}
export interface PinnedFolderView {
  readonly path: string;
  /** False when the folder no longer exists or cannot be read. */
  readonly available: boolean;
  readonly files: readonly WorkspaceFile[];
}
export interface WorkspaceView {
  readonly pinned: readonly PinnedFolderView[];
  readonly recent: readonly WorkspaceFile[];
}
/** How a file on disk compares with what the app last read or saved. "unknown" means the app has no record to compare. */
export type FileState = "unchanged" | "modified" | "deleted" | "unknown";

export interface IpcResponses {
  /** `packed` is read with unpackResult. `droppedResults`: older results of other tabs that can no longer be exported. */
  readonly runQuery: IpcResult<{ readonly resultId: string; readonly packed: Uint8Array; readonly durationMs: number; readonly droppedResults: readonly string[] }>;
  readonly cancelQuery: IpcResult<null>;
  readonly testConnection: IpcResult<{ readonly durationMs: number }>;
  readonly loadMetadata: IpcResult<{ readonly names: readonly string[] }>;
  /** `notice` is set for Prod exports and is shown to the person after saving. */
  readonly exportResults: IpcResult<{ readonly saved: boolean; readonly fileName: string | null; readonly notice: string | null }>;
  readonly readFile: IpcResult<{ readonly text: string }>;
  readonly saveFile: IpcResult<{ readonly path: string | null }>;
  readonly getStartupNotes: IpcResult<{ readonly notes: readonly string[] }>;
  readonly getSession: IpcResult<SessionState | null>;
  readonly saveSession: IpcResult<null>;
  readonly listEnvironments: IpcResult<{ readonly environments: readonly EnvironmentSummary[] }>;
  readonly saveEnvironment: IpcResult<{ readonly environment: EnvironmentSummary }>;
  readonly deleteEnvironment: IpcResult<null>;
  /** Counts only. `passwordsLeft`: saved passwords that Windows did not delete. */
  readonly deleteAllEnvironments: IpcResult<{ readonly environments: number; readonly passwords: number; readonly passwordsLeft: number }>;
  readonly setPassword: IpcResult<null>;
  readonly clearPassword: IpcResult<null>;
  readonly getWorkspace: IpcResult<WorkspaceView>;
  readonly pinFolder: IpcResult<WorkspaceView>;
  readonly unpinFolder: IpcResult<WorkspaceView>;
  readonly clearRecentFiles: IpcResult<WorkspaceView>;
  readonly openFile: IpcResult<{ readonly opened: { readonly path: string; readonly text: string } | null }>;
  readonly checkFiles: IpcResult<{ readonly states: readonly { readonly path: string; readonly state: FileState }[] }>;
  readonly acceptFile: IpcResult<null>;
  readonly writeAutosave: IpcResult<null>;
  /** `fileChanged`: the file on disk is not the one these edits were made from. */
  readonly readAutosave: IpcResult<{ readonly text: string | null; readonly fileChanged: boolean }>;
  readonly clearAutosave: IpcResult<null>;
  readonly listAutosaves: IpcResult<{ readonly copies: readonly AutosaveCopyInfo[] }>;
  readonly readyToClose: IpcResult<null>;
  readonly getHistory: IpcResult<{ readonly entries: readonly HistoryEntry[] }>;
  readonly deleteHistoryEntry: IpcResult<null>;
  readonly deleteTabHistory: IpcResult<null>;
  readonly closeTab: IpcResult<null>;
  readonly clearHistory: IpcResult<null>;
  readonly getHistorySettings: IpcResult<HistorySettings>;
  readonly saveHistorySettings: IpcResult<HistorySettings>;
  /** What is saved for an environment: when and how many names each application has (loadedAt is null when not loaded), and all names together, sorted. */
  readonly getMetadata: IpcResult<{
    readonly applications: readonly { readonly id: ApplicationId; readonly loadedAt: string | null; readonly count: number }[];
    readonly tables: readonly string[];
    /** Which of the names are views. Names saved before this was recorded are not listed here. */
    readonly views: readonly string[];
    /** How many tables and views have their columns saved on this computer. */
    readonly columnTables: number;
  }>;
  /** `incomplete` is true when some part of the list was cut off by the row limit. `columnTables` is how many tables and views had their columns loaded in this run. */
  readonly refreshMetadata: IpcResult<{ readonly loadedAt: string; readonly tableCount: number; readonly incomplete: boolean; readonly columnTables: number }>;
  readonly getColumns: IpcResult<{ readonly names: readonly string[] }>;
  /** The custom themes found in the themes folder, and the files that are left out. Built-in themes are not listed. */
  readonly listThemes: IpcResult<{ readonly themes: readonly Theme[]; readonly rejected: readonly { readonly file: string; readonly reason: string }[] }>;
  /** Colours for the window's own minimize, maximize and close buttons. */
  readonly applyWindowColours: IpcResult<null>;
  readonly openThemesFolder: IpcResult<null>;
  /** Watch the themes folder, or stop. Only Settings, General asks for it. */
  readonly watchThemes: IpcResult<null>;
  /** Delete the file of a custom theme. The window names it by ID. */
  readonly deleteTheme: IpcResult<null>;
  /** File, Exit: the same as the X of the window, so the text is saved first. */
  readonly exitApp: IpcResult<null>;
  readonly getStoragePaths: IpcResult<StoragePaths>;
  /** The text on the clipboard (empty when it holds something else), cut at 1,000,000 characters. */
  readonly readClipboard: IpcResult<{ readonly text: string }>;
  /** Asks GitHub for the list of releases, only when the person asks. Nothing is sent but the request itself; nothing is installed. */
  readonly checkForUpdates: IpcResult<{ readonly status: "up_to_date" | "available"; readonly current: string; readonly latest: string; readonly prerelease: boolean }>;
  /** Opens the page of the release found by the last check (or the list of releases) in the browser. The address is chosen in the shell. */
  readonly openUpdatePage: IpcResult<null>;
  /** Opens a guide on GitHub in the browser. The address is chosen in the shell. */
  readonly openGuide: IpcResult<null>;
  readonly openStorageFolder: IpcResult<null>;
  /** Looked up when asked and kept in memory only: the kind of object, and each column's type and whether it is part of the primary key. */
  readonly getColumnDetails: IpcResult<{ readonly kind: "TABLE" | "VIEW" | null; readonly columns: readonly ColumnDetail[] }>;
  readonly clearMetadata: IpcResult<null>;
  readonly getMetadataSettings: IpcResult<MetadataSettings>;
  readonly saveMetadataSettings: IpcResult<MetadataSettings>;
  readonly getSignInStatus: IpcResult<{ readonly statuses: readonly SignInStatusEntry[] }>;
  /** Opens the sign-in window and waits until it ends. Fails with kind `cancelled` when the window was closed without signing in. */
  /** Creates SQL Sight's data model and report in BI Publisher, and saves the path of the report. `created` is false when the report was there already. */
  /** The path is not saved yet: the person does that with Save. */
  readonly publishReport: IpcResult<{ readonly reportPath: string }>;
  readonly signIn: IpcResult<null>;
  readonly signOut: IpcResult<null>;
  readonly getAssistantSettings: IpcResult<AssistantSettings>;
  readonly saveAssistantSettings: IpcResult<AssistantSettings>;
  /** `copied` is true when the prompt was put on the clipboard to paste; `truncated` when the address version had to be shortened. */
  readonly getPreferences: IpcResult<Preferences>;
  readonly savePreferences: IpcResult<Preferences>;
  readonly buildQuestion: IpcResult<{ readonly question: string }>;
  readonly askAssistant: IpcResult<{ readonly providerName: string; readonly copied: boolean; readonly truncated: boolean }>;
}

/** The functions the window can call: one per channel, typed from the request and response shapes. */
export type IpcApi = { readonly [K in IpcChannelName]: (request: IpcRequests[K]) => Promise<IpcResponses[K]> };

// ---- Field rules ----------------------------------------------------------

const ID = { min: 1, max: LIMITS.idChars, pattern: /^[A-Za-z0-9_-]+$/, patternHint: "may only contain letters, digits, - and _" } as const;
const BIND_NAME = /^(?:[A-Za-z_][A-Za-z0-9_$#]{0,29}|\d{1,3})$/;
const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;
const OBJECT_NAME = { min: 1, max: 128, pattern: /^[A-Za-z][A-Za-z0-9_$#]*$/, patternHint: "is not a valid table name" } as const;
const ENVIRONMENT_FIELDS = ["id", "name", "type", "tenantUrl", "reportPath", "username", "authMode"] as const;
const SQL_TEXT = { min: 1, max: LIMITS.sqlChars } as const;

/** Read a path field and return its canonical form, or fail. */
function pathField(r: ObjectReader, key: string): string {
  return canonicalPath(r.string(key, { min: 1, max: LIMITS.pathChars }), `request.${key}`);
}

function canonicalPath(raw: string, label: string): string {
  const n = normalizeWindowsPath(raw);
  if (!n.ok) return invalidField(label, "is not a usable path");
  if (n.isUnc) return invalidField(label, "must be on a local drive");
  return n.path;
}

/** A file name with no folder part, valid on Windows. */
function checkedFileName(name: string, label: string): string {
  // Reuse the path rules: "C:\<name>" must stay one plain segment under the drive root.
  const n = normalizeWindowsPath(`C:\\${name}`);
  if (name.includes("\\") || name.includes("/") || !n.ok || n.path !== `C:\\${name}`) {
    return invalidField(label, "is not a valid file name");
  }
  return name;
}

function readBind(name: string, value: unknown, path: string): BindValue {
  if (name === "__proto__" || !BIND_NAME.test(name)) return invalidField(path, "has an invalid bind name");
  return ObjectReader.item(value, ["type", "value"], path, (b) => {
    const type = b.oneOf("type", ["text", "number", "date", "timestamp", "null"] as const);
    if (type === "null") {
      if (b.optionalString("value", { max: 0 }) !== undefined) return invalidField(path, "must not have a value when it is null");
      return { type: "null" };
    }
    const max = type === "text" ? MAX_TEXT_BIND_CHARS : 64;
    return { type, value: b.string("value", { max }) };
  });
}

function readTab(item: unknown, path: string): SessionTab {
  return ObjectReader.item(item, ["id", "title", "filePath", "environmentId", "view"], path, (t) => {
    const rawPath = t.nullableString("filePath", { min: 1, max: LIMITS.pathChars });
    const view = t.optionalObject("view", ["line", "column", "scrollTop"], (v) => ({
      line: v.integer("line", 1, 10_000_000),
      column: v.integer("column", 1, 1_000_000),
      scrollTop: v.integer("scrollTop", 0, 100_000_000),
    }));
    return {
      ...(view === undefined ? {} : { view }),
      id: t.string("id", ID),
      title: t.string("title", { max: LIMITS.titleChars }),
      filePath: rawPath === null ? null : canonicalPath(rawPath, `${path}.filePath`),
      environmentId: t.nullableString("environmentId", ID),
    };
  });
}

// ---- Validators -----------------------------------------------------------

/** One validator per channel. The compiler rejects a channel that is missing or has the wrong shape. */
export const requestValidators: { readonly [K in IpcChannelName]: (payload: unknown) => IpcValidation<IpcRequests[K]> } = {
  runQuery: (p) =>
    readRequest(p, ["requestId", "environmentId", "tabId", "sql", "binds", "rowLimit", "timeoutSeconds"], (r) => {
      const rowLimit = r.optionalInteger("rowLimit", ROW_LIMIT_RANGE.min, ROW_LIMIT_RANGE.max);
      const timeoutSeconds = r.optionalInteger("timeoutSeconds", TIMEOUT_SECONDS_RANGE.min, TIMEOUT_SECONDS_RANGE.max);
      return {
        requestId: r.string("requestId", ID),
        environmentId: r.string("environmentId", ID),
        tabId: r.string("tabId", ID),
        sql: r.string("sql", SQL_TEXT),
        binds: r.record("binds", LIMITS.maxBinds, readBind),
        ...(rowLimit === undefined ? {} : { rowLimit }),
        ...(timeoutSeconds === undefined ? {} : { timeoutSeconds }),
      };
    }),
  cancelQuery: (p) => readRequest(p, ["requestId"], (r) => ({ requestId: r.string("requestId", ID) })),
  testConnection: (p) =>
    readRequest(p, ["requestId", "environmentId"], (r) => ({
      requestId: r.string("requestId", ID),
      environmentId: r.string("environmentId", ID),
    })),
  loadMetadata: (p) =>
    readRequest(p, ["requestId", "environmentId", "scope", "table"], (r) => {
      const scope = r.oneOf("scope", ["tables", "columns"] as const);
      const table = r.optionalString("table", OBJECT_NAME);
      if (scope === "columns" && table === undefined) return invalidField("request.table", "is required for columns");
      if (scope === "tables" && table !== undefined) return invalidField("request.table", "is only used for columns");
      const base = { requestId: r.string("requestId", ID), environmentId: r.string("environmentId", ID), scope };
      return table === undefined ? base : { ...base, table };
    }),
  exportResults: (p) =>
    readRequest(p, ["resultId", "format", "delimiter", "bom", "title", "rowOrder"], (r) => {
      const delimiter = r.optionalOneOf("delimiter", [",", ";", "\t", "|"] as const);
      const bom = r.optionalBoolean("bom");
      const format = r.oneOf("format", ["csv", "xlsx"] as const);
      const rowOrder = r.optionalArray("rowOrder", LIMITS.maxExportRows, (item, path) =>
        typeof item === "number" && Number.isSafeInteger(item) && item >= 0 ? item : invalidField(path, "must be a row position (a whole number, 0 or more)"),
      );
      if (format === "xlsx" && (delimiter !== undefined || bom !== undefined)) {
        return invalidField("request.format", "xlsx has no delimiter or byte order mark");
      }
      return {
        resultId: r.string("resultId", ID),
        format,
        title: r.string("title", { max: LIMITS.titleChars }),
        ...(delimiter === undefined ? {} : { delimiter }),
        ...(bom === undefined ? {} : { bom }),
        ...(rowOrder === undefined ? {} : { rowOrder }),
      };
    }),
  readFile: (p) => readRequest(p, ["path"], (r) => ({ path: pathField(r, "path") })),
  saveFile: (p) =>
    readRequest(p, ["path", "text", "suggestedName", "overwriteExternal"], (r) => {
      const rawPath = r.nullableString("path", { min: 1, max: LIMITS.pathChars });
      const path = rawPath === null ? null : canonicalPath(rawPath, "request.path");
      const text = r.string("text", { max: LIMITS.fileTextChars });
      const suggestedName = r.optionalString("suggestedName", { min: 1, max: LIMITS.fileNameChars });
      if (suggestedName !== undefined) checkedFileName(suggestedName, "request.suggestedName");
      const overwriteExternal = r.optionalBoolean("overwriteExternal");
      return { path, text, ...(suggestedName === undefined ? {} : { suggestedName }), ...(overwriteExternal === undefined ? {} : { overwriteExternal }) };
    }),
  getStartupNotes: (p) => readRequest(p, [], () => ({})),
  getSession: (p) => readRequest(p, [], () => ({})),
  saveSession: (p) =>
    readRequest(p, ["session"], (r) => ({
      session: r.object("session", ["schemaVersion", "activeTabId", "tabs"], (s) => {
        s.literal("schemaVersion", 1);
        const tabs = s.array("tabs", LIMITS.maxTabs, readTab);
        const activeTabId = s.nullableString("activeTabId", ID);
        if (activeTabId !== null && !tabs.some((t) => t.id === activeTabId)) {
          return invalidField("request.session.activeTabId", "does not match any tab");
        }
        if (new Set(tabs.map((t) => t.id)).size !== tabs.length) return invalidField("request.session.tabs", "has repeated ids");
        return { schemaVersion: 1 as const, activeTabId, tabs };
      }),
    })),
  listEnvironments: (p) => readRequest(p, [], () => ({})),
  saveEnvironment: (p) =>
    readRequest(p, ["environment"], (r) => ({
      environment: r.object("environment", ENVIRONMENT_FIELDS, (e) => {
        const id = e.optionalString("id", ID);
        const fields = {
          name: e.string("name", { min: 1, max: 100 }),
          type: e.oneOf("type", ["dev", "test", "prod"] as const),
          tenantUrl: e.string("tenantUrl", { min: 1, max: 300 }),
          reportPath: e.string("reportPath", { max: 300 }),
          username: e.string("username", { max: 200 }),
          authMode: e.oneOf("authMode", AUTH_MODES),
        };
        // Apply the full environment rules here, so a bad value never reaches the shell. A new environment gets its ID there.
        const checked = validateEnvironmentInput({ id: id ?? "new", ...fields });
        if (!checked.ok) return invalidField("request.environment", checked.message);
        return { ...(id === undefined ? {} : { id }), ...fields };
      }),
    })),
  deleteAllEnvironments: (p) => readRequest(p, [], () => ({})),
  deleteEnvironment: (p) => readRequest(p, ["environmentId"], (r) => ({ environmentId: r.string("environmentId", ID) })),
  setPassword: (p) =>
    readRequest(p, ["environmentId", "password"], (r) => ({
      environmentId: r.string("environmentId", ID),
      // Never echoed in an error message: the reader reports the field name only.
      password: r.string("password", { min: 1, max: LIMITS.passwordChars }),
    })),
  clearPassword: (p) => readRequest(p, ["environmentId"], (r) => ({ environmentId: r.string("environmentId", ID) })),
  getWorkspace: (p) => readRequest(p, [], () => ({})),
  pinFolder: (p) => readRequest(p, [], () => ({})),
  clearRecentFiles: (p) => readRequest(p, [], () => ({})),
  unpinFolder: (p) => readRequest(p, ["path"], (r) => ({ path: pathField(r, "path") })),
  openFile: (p) =>
    readRequest(p, ["path"], (r) => {
      const raw = r.nullableString("path", { min: 1, max: LIMITS.pathChars });
      return { path: raw === null ? null : canonicalPath(raw, "request.path") };
    }),
  checkFiles: (p) =>
    readRequest(p, ["paths"], (r) => ({
      paths: r.array("paths", LIMITS.maxTabs, (item, path) =>
        typeof item === "string" && item.length >= 1 && item.length <= LIMITS.pathChars ? canonicalPath(item, path) : invalidField(path, "must be a path"),
      ),
    })),
  acceptFile: (p) => readRequest(p, ["path"], (r) => ({ path: pathField(r, "path") })),
  writeAutosave: (p) =>
    readRequest(p, ["docId", "kind", "text", "filePath"], (r) => {
      const filePath = r.optionalString("filePath", { min: 1, max: LIMITS.pathChars });
      return {
        docId: r.string("docId", ID),
        kind: r.oneOf("kind", ["untitled", "edit"] as const),
        text: r.string("text", { max: LIMITS.fileTextChars }),
        ...(filePath === undefined ? {} : { filePath: canonicalPath(filePath, "request.filePath") }),
      };
    }),
  readAutosave: (p) => readRequest(p, ["docId", "kind"], (r) => ({ docId: r.string("docId", ID), kind: r.oneOf("kind", ["untitled", "edit"] as const) })),
  clearAutosave: (p) => readRequest(p, ["docId"], (r) => ({ docId: r.string("docId", ID) })),
  listAutosaves: (p) => readRequest(p, [], () => ({})),
  readyToClose: (p) => readRequest(p, ["answer"], (r) => ({ answer: r.oneOf("answer", CLOSE_ANSWERS) })),
  getHistory: (p) =>
    readRequest(p, ["environmentId", "tabId", "text", "limit", "offset"], (r) => {
      const environmentId = r.optionalString("environmentId", ID);
      const tabId = r.optionalString("tabId", ID);
      const text = r.optionalString("text", { max: 200 });
      return {
        ...(environmentId === undefined ? {} : { environmentId }),
        ...(tabId === undefined ? {} : { tabId }),
        ...(text === undefined || text === "" ? {} : { text }),
        limit: r.integer("limit", 1, MAX_PAGE_SIZE),
        offset: r.integer("offset", 0, 1_000_000),
      };
    }),
  deleteHistoryEntry: (p) => readRequest(p, ["id"], (r) => ({ id: r.integer("id", 1, Number.MAX_SAFE_INTEGER) })),
  deleteTabHistory: (p) => readRequest(p, ["tabId"], (r) => ({ tabId: r.string("tabId", ID) })),
  closeTab: (p) => readRequest(p, ["tabId"], (r) => ({ tabId: r.string("tabId", ID) })),
  clearHistory: (p) => readRequest(p, [], () => ({})),
  getHistorySettings: (p) => readRequest(p, [], () => ({})),
  getMetadata: (p) => readRequest(p, ["environmentId"], (r) => ({ environmentId: r.string("environmentId", ID) })),
  refreshMetadata: (p) =>
    readRequest(p, ["requestId", "environmentId", "applicationId"], (r) => ({
      requestId: r.string("requestId", ID),
      environmentId: r.string("environmentId", ID),
      applicationId: r.oneOf("applicationId", APPLICATION_IDS),
    })),
  getColumns: (p) =>
    readRequest(p, ["requestId", "environmentId", "table"], (r) => ({
      requestId: r.string("requestId", ID),
      environmentId: r.string("environmentId", ID),
      table: r.string("table", OBJECT_NAME),
    })),
  getColumnDetails: (p) =>
    readRequest(p, ["requestId", "environmentId", "table"], (r) => ({
      requestId: r.string("requestId", ID),
      environmentId: r.string("environmentId", ID),
      table: r.string("table", OBJECT_NAME),
    })),
  clearMetadata: (p) => readRequest(p, ["environmentId"], (r) => ({ environmentId: r.string("environmentId", ID) })),
  listThemes: (p) => readRequest(p, [], () => ({})),
  openThemesFolder: (p) => readRequest(p, [], () => ({})),
  watchThemes: (p) => readRequest(p, ["on"], (r) => ({ on: r.boolean("on") })),
  deleteTheme: (p) => readRequest(p, ["id"], (r) => ({ id: r.string("id", { min: 1, max: 40, pattern: THEME_ID, patternHint: "must be the ID of a theme" }) })),
  exitApp: (p) => readRequest(p, [], () => ({})),
  getStoragePaths: (p) => readRequest(p, [], () => ({})),
  readClipboard: (p) => readRequest(p, [], () => ({})),
  checkForUpdates: (p) => readRequest(p, [], () => ({})),
  openUpdatePage: (p) => readRequest(p, [], () => ({})),
  openGuide: (p) => readRequest(p, ["guide"], (r) => ({ guide: r.oneOf("guide", GUIDE_IDS) })),
  openStorageFolder: (p) => readRequest(p, ["target"], (r) => ({ target: r.oneOf("target", STORAGE_TARGETS) })),
  applyWindowColours: (p) =>
    readRequest(p, ["titleBar", "symbols"], (r) => ({
      titleBar: r.string("titleBar", { min: 7, max: 7, pattern: HEX_COLOUR, patternHint: "must look like #1A2B3C" }),
      symbols: r.string("symbols", { min: 7, max: 7, pattern: HEX_COLOUR, patternHint: "must look like #1A2B3C" }),
    })),
  getMetadataSettings: (p) => readRequest(p, [], () => ({})),
  saveMetadataSettings: (p) =>
    readRequest(p, ["settings"], (r) => ({
      settings: r.object("settings", ["applications"], (s) => {
        const applications = s.array("applications", APPLICATION_IDS.length, (item) => item);
        const checked = validateMetadataSettings({ applications });
        if (!checked.ok) return invalidField("request.settings.applications", "must list HCM, Financials, Supply Chain and Common features, each with upper-case prefixes");
        // Repeats would be silently dropped by the check; refuse them instead of changing what was sent.
        const same = checked.value.applications.every((a, i) => {
          const sent = (applications[i] as { prefixes: unknown[] }).prefixes;
          return a.prefixes.length === sent.length;
        });
        return same ? checked.value : invalidField("request.settings.applications", "has a prefix listed twice");
      }),
    })),
  getSignInStatus: (p) => readRequest(p, [], () => ({})),
  publishReport: (p) =>
    readRequest(p, ["requestId", "environmentId", "place"], (r) => ({
      requestId: r.string("requestId", ID),
      environmentId: r.string("environmentId", ID),
      place: r.oneOf("place", ["my_folders", "custom"] as const),
    })),
  signIn: (p) => readRequest(p, ["environmentId"], (r) => ({ environmentId: r.string("environmentId", ID) })),
  signOut: (p) => readRequest(p, ["environmentId"], (r) => ({ environmentId: r.string("environmentId", ID) })),
  getAssistantSettings: (p) => readRequest(p, [], () => ({})),
  saveAssistantSettings: (p) =>
    readRequest(p, ["settings"], (r) => ({
      settings: r.object("settings", ["providerId", "customUrl", "acknowledged"], (s) => {
        const candidate = {
          providerId: s.string("providerId", { min: 1, max: 20 }),
          customUrl: s.nullableString("customUrl", { max: 500 }),
          acknowledged: s.boolean("acknowledged"),
        };
        const checked = validateAssistantSettings(candidate);
        return checked.ok ? checked.value : invalidField("request.settings", checked.message.replace(/\.$/, ""));
      }),
    })),
  getPreferences: (p) => readRequest(p, [], () => ({})),
  savePreferences: (p) =>
    readRequest(p, ["preferences"], (r) => ({
      preferences: r.object("preferences", ["theme", "followSystemTheme", "interfaceSize", "editorFontSize", "editorFont", "tabKey", "wordWrap", "lineNumbers", "indentGuides", "formatIndent", "format", "showToolbar", "showWhitespace", "newTabEnvironmentId", "rowLimit", "timeoutSeconds", "startPanelHidden", "panelWidth", "resultsHeight", "diagnosticsEnabled"], (s) => {
        const candidate = {
          theme: s.string("theme", { min: 1, max: 40 }),
          followSystemTheme: s.boolean("followSystemTheme"),
          interfaceSize: s.integer("interfaceSize", 1, 1000),
          editorFontSize: s.integer("editorFontSize", 1, 1000),
          editorFont: s.string("editorFont", { min: 1, max: 20 }),
          tabKey: s.string("tabKey", { min: 1, max: 20 }),
          wordWrap: s.boolean("wordWrap"),
          lineNumbers: s.boolean("lineNumbers"),
          indentGuides: s.boolean("indentGuides"),
          formatIndent: s.integer("formatIndent", 1, 100),
          format: s.object("format", ["keywordCase", "commaPosition", "logicalOperator", "indentStyle", "denseOperators", "useTabs", "expressionWidth"], (f) => ({
            keywordCase: f.string("keywordCase", { min: 1, max: 20 }),
            commaPosition: f.string("commaPosition", { min: 1, max: 20 }),
            logicalOperator: f.string("logicalOperator", { min: 1, max: 20 }),
            indentStyle: f.string("indentStyle", { min: 1, max: 20 }),
            denseOperators: f.boolean("denseOperators"),
            useTabs: f.boolean("useTabs"),
            expressionWidth: f.integer("expressionWidth", 1, 1000),
          })),
          showToolbar: s.boolean("showToolbar"),
          showWhitespace: s.boolean("showWhitespace"),
          newTabEnvironmentId: s.nullableString("newTabEnvironmentId", { max: 64 }),
          rowLimit: s.integer("rowLimit", 1, 1_000_000),
          timeoutSeconds: s.integer("timeoutSeconds", 1, 3600),
          startPanelHidden: s.boolean("startPanelHidden"),
          panelWidth: s.integer("panelWidth", 1, 10_000),
          resultsHeight: s.integer("resultsHeight", 1, 10_000),
          diagnosticsEnabled: s.boolean("diagnosticsEnabled"),
        };
        const checked = validatePreferences(candidate);
        return checked.ok ? checked.value : invalidField("request.preferences", checked.message.replace(/\.$/, ""));
      }),
    })),
  askAssistant: (p) => readRequest(p, ["question"], (r) => ({ question: r.string("question", { min: 1, max: LIMITS.questionChars }) })),
  buildQuestion: (p) =>
    readRequest(p, ["sql", "error", "schema"], (r) => ({
      sql: r.string("sql", { max: LIMITS.sqlChars }),
      error: r.nullableString("error", { max: 2000 }),
      schema: r.array("schema", 5, (item, path) =>
        ObjectReader.item(item, ["table", "columns"], path, (t) => ({
          table: t.string("table", OBJECT_NAME),
          columns: t.array("columns", 300, (c, cpath) => (typeof c === "string" && c.length <= 128 ? c : invalidField(cpath, "must be a column name"))),
        })),
      ),
    })),
  saveHistorySettings: (p) =>
    readRequest(p, ["settings"], (r) => ({
      settings: r.object("settings", ["enabled", "maxEntries", "retentionDays"], (s) => ({
        enabled: s.boolean("enabled"),
        maxEntries: s.integer("maxEntries", 1, MAX_HISTORY_ENTRIES),
        retentionDays: s.nullableInteger("retentionDays", 1, MAX_RETENTION_DAYS),
      })),
    })),
};

/** Validate the payload of a message on a known channel. */
export function validateRequest<K extends IpcChannelName>(channel: K, payload: unknown): IpcValidation<IpcRequests[K]> {
  return requestValidators[channel](payload);
}

/** True when the string is one of our channel names. Anything else is dropped before reaching a handler. */
export function isKnownChannel(name: string): boolean {
  return Object.values<string>(IPC_CHANNELS).includes(name);
}
