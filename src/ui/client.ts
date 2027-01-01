/**
 * The window's only way to reach the privileged side. It wraps the bridge the
 * preload exposes (`window.sqlsight`) so that every call returns a typed result:
 * a missing bridge, a refused request or an unexpected rejection becomes a failure
 * the screen can show, never an exception that escapes into a component.
 */

import type { EventApi, IpcApi, IpcChannelName, IpcFailure, MetadataProgress } from "../core/ipc/contracts";

declare global {
  interface Window {
    /** Present only when the preload ran; see src/shell/preload.ts. */
    sqlsight?: IpcApi & Partial<EventApi>;
  }
}

/** Every channel, listed once. The type makes the compiler reject a channel that is missing here. */
const CHANNEL_TABLE: Record<IpcChannelName, true> = {
  runQuery: true,
  cancelQuery: true,
  testConnection: true,
  loadMetadata: true,
  exportResults: true,
  readFile: true,
  clearRecentFiles: true,
  saveFile: true,
  getStartupNotes: true,
  getSession: true,
  saveSession: true,
  listEnvironments: true,
  saveEnvironment: true,
  deleteEnvironment: true,
  deleteAllEnvironments: true,
  setPassword: true,
  clearPassword: true,
  getWorkspace: true,
  pinFolder: true,
  unpinFolder: true,
  getSignInStatus: true,
  publishReport: true,
  signIn: true,
  signOut: true,
  getPreferences: true,
  savePreferences: true,
  getAssistantSettings: true,
  saveAssistantSettings: true,
  buildQuestion: true,
  askAssistant: true,
  getMetadata: true,
  refreshMetadata: true,
  getColumns: true,
  listThemes: true,
  openThemesFolder: true,
  watchThemes: true,
  deleteTheme: true,
  exitApp: true,
  getStoragePaths: true,
  readClipboard: true,
  checkForUpdates: true,
  openUpdatePage: true,
  openGuide: true,
  openStorageFolder: true,
  applyWindowColours: true,
  getColumnDetails: true,
  clearMetadata: true,
  getMetadataSettings: true,
  saveMetadataSettings: true,
  getHistory: true,
  deleteHistoryEntry: true,
  deleteTabHistory: true,
  closeTab: true,
  clearHistory: true,
  getHistorySettings: true,
  saveHistorySettings: true,
  openFile: true,
  checkFiles: true,
  acceptFile: true,
  writeAutosave: true,
  readAutosave: true,
  clearAutosave: true,
  listAutosaves: true,
  readyToClose: true,
};
const CHANNELS = Object.keys(CHANNEL_TABLE) as IpcChannelName[];

const UNAVAILABLE: IpcFailure = { kind: "unavailable", message: "SQL Sight had an internal problem. Restart it." };
const FAILED: IpcFailure = { kind: "internal", message: "SQL Sight had a problem. Try again. If the problem continues, restart SQL Sight." };

/** The failure branch shared by every response type. */
function failure(error: IpcFailure): { readonly ok: false; readonly error: IpcFailure } {
  return { ok: false, error };
}

/** Wrap a bridge (or its absence) into a client whose calls never throw. */
export function createClient(bridge: IpcApi | undefined): IpcApi {
  // The typed shape is restored at the end: each entry has exactly its channel's own request and response types.
  const call = async (name: IpcChannelName, request: unknown): Promise<unknown> => {
    if (bridge === undefined) return failure(UNAVAILABLE);
    try {
      const fn = bridge[name] as (request: unknown) => Promise<unknown>;
      return await fn(request);
    } catch {
      return failure(FAILED);
    }
  };
  const entries = CHANNELS.map((name): [IpcChannelName, (request: unknown) => Promise<unknown>] => [name, (request) => call(name, request)]);
  return Object.fromEntries(entries) as unknown as IpcApi;
}

/** Counts from a running metadata load (which phase, how many done of how many). */
export function onMetadataProgress(callback: (progress: MetadataProgress) => void): () => void {
  return window.sqlsight?.onMetadataProgress?.(callback) ?? (() => undefined);
}

/** The window is closing and waits for the text to be saved. Answer with readyToClose. */
export function onBeforeClose(callback: (mayAsk: boolean) => void): () => void {
  return window.sqlsight?.onBeforeClose?.(callback) ?? (() => undefined);
}

/** Listen for "some open file's folder changed". Returns a way to stop; does nothing when the bridge is missing. */
export function onThemesChanged(callback: () => void): () => void {
  return window.sqlsight?.onThemesChanged?.(callback) ?? (() => undefined);
}

export function onFilesChanged(callback: () => void): () => void {
  return window.sqlsight?.onFilesChanged?.(callback) ?? (() => undefined);
}
