/**
 * Runs in the window before the page, with a bridge to the privileged side. It
 * exposes exactly one function per channel and nothing else: no raw ipcRenderer,
 * no Node APIs, no way to name a channel the app does not define. The window then
 * calls `window.sqlsight.runQuery(...)` and so on.
 *
 * Besides the request functions it adds four listeners (EventApi). It must stay tiny and import only the channel table from core (bundled in).
 */

import { contextBridge, ipcRenderer } from "electron";
import { BEFORE_CLOSE_EVENT, FILES_CHANGED_EVENT, IPC_CHANNELS, METADATA_PROGRESS_EVENT, THEMES_CHANGED_EVENT } from "../core/ipc/contracts";
import type { EventApi, IpcApi, IpcChannelName, MetadataProgress } from "../core/ipc/contracts";

const names = Object.keys(IPC_CHANNELS) as IpcChannelName[];
const api = Object.fromEntries(
  names.map((name) => [name, (request: unknown): Promise<unknown> => ipcRenderer.invoke(IPC_CHANNELS[name], request)]),
) as unknown as IpcApi;

// What the shell pushes: a bare signal, a signal with a yes or no, and the counts below. The page never sees the event object.
const events: EventApi = {
  onFilesChanged: (callback) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on(FILES_CHANGED_EVENT, listener);
    return () => {
      ipcRenderer.removeListener(FILES_CHANGED_EVENT, listener);
    };
  },
  onThemesChanged: (callback) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on(THEMES_CHANGED_EVENT, listener);
    return () => {
      ipcRenderer.removeListener(THEMES_CHANGED_EVENT, listener);
    };
  },
  onBeforeClose: (callback) => {
    const listener = (_event: unknown, mayAsk: unknown): void => {
      callback(mayAsk === true);
    };
    ipcRenderer.on(BEFORE_CLOSE_EVENT, listener);
    return () => {
      ipcRenderer.removeListener(BEFORE_CLOSE_EVENT, listener);
    };
  },
  // Counts from a metadata load. Only the four known fields are passed on, and only when they have the right types.
  onMetadataProgress: (callback) => {
    const listener = (_event: unknown, raw: unknown): void => {
      const p = raw as Partial<MetadataProgress> | null;
      if (p === null || typeof p !== "object") return;
      if (typeof p.requestId !== "string" || (p.phase !== "names" && p.phase !== "columns") || typeof p.done !== "number" || typeof p.total !== "number") return;
      callback({ requestId: p.requestId, phase: p.phase, done: p.done, total: p.total });
    };
    ipcRenderer.on(METADATA_PROGRESS_EVENT, listener);
    return () => {
      ipcRenderer.removeListener(METADATA_PROGRESS_EVENT, listener);
    };
  },
};

contextBridge.exposeInMainWorld("sqlsight", { ...api, ...events });
