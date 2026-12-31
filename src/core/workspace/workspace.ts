/**
 * The person's workspace settings: pinned folders, recent files, and the folders
 * the app has been allowed to read and write in. Stored in settings.json.
 *
 * "Trusted" folders are the ones the person picked through a dialog or pinned. The
 * window may only ask to read or save files inside them, so a compromised page
 * cannot name an arbitrary path. Everything here is a pure function.
 */

import { isInside, normalizeWindowsPath, parentOf } from "../path/windowsPath";
import type { Validation } from "../storage/jsonStore";

export interface WorkspaceSettings {
  readonly schemaVersion: 1;
  readonly pinnedFolders: readonly string[];
  /** Newest first. */
  readonly recentFiles: readonly string[];
  /** Folders of files opened or saved through a dialog (newest first), besides the pinned ones. */
  readonly trustedFolders: readonly string[];
  /** Where unsaved text is kept instead of the default, or null for the default (inside the data folder). Set only through a folder dialog. */
  readonly autosaveFolder: string | null;
}

export const WORKSPACE_SCHEMA_VERSION = 1;
export const MAX_PINNED_FOLDERS = 50;
export const MAX_RECENT_FILES = 10;
export const MAX_TRUSTED_FOLDERS = 100;

export const EMPTY_WORKSPACE: WorkspaceSettings = { schemaVersion: 1, pinnedFolders: [], recentFiles: [], trustedFolders: [], autosaveFolder: null };

const KEYS = ["schemaVersion", "pinnedFolders", "recentFiles", "trustedFolders", "autosaveFolder"];

function pathList(raw: unknown, label: string, max: number): Validation<readonly string[]> {
  if (!Array.isArray(raw)) return { ok: false, message: `${label} must be a list.` };
  if (raw.length > max) return { ok: false, message: `${label} has too many entries.` };
  const paths: string[] = [];
  for (const item of raw as unknown[]) {
    if (typeof item !== "string") return { ok: false, message: `${label} must hold paths.` };
    const n = normalizeWindowsPath(item);
    if (!n.ok || n.isUnc || n.path !== item) return { ok: false, message: `${label} has a path that is not a canonical local path.` };
    paths.push(item);
  }
  return { ok: true, value: paths };
}

/** Validator for settings.json, for use with the JSON store. */
export function validateWorkspace(raw: unknown): Validation<WorkspaceSettings> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, message: "The file is not an object." };
  const record = raw as Record<string, unknown>;
  for (const key of Object.keys(record)) if (!KEYS.includes(key)) return { ok: false, message: `The file has an unexpected field "${key.slice(0, 40)}".` };
  if (record["schemaVersion"] !== WORKSPACE_SCHEMA_VERSION) return { ok: false, message: "The file has an unsupported schemaVersion." };
  const pinned = pathList(record["pinnedFolders"], "pinnedFolders", MAX_PINNED_FOLDERS);
  if (!pinned.ok) return pinned;
  const recent = pathList(record["recentFiles"], "recentFiles", MAX_RECENT_FILES);
  if (!recent.ok) return recent;
  const trusted = pathList(record["trustedFolders"], "trustedFolders", MAX_TRUSTED_FOLDERS);
  if (!trusted.ok) return trusted;
  // Absent in files written before this setting existed.
  const rawAutosave = record["autosaveFolder"];
  let autosaveFolder: string | null = null;
  if (rawAutosave !== undefined && rawAutosave !== null) {
    const n = typeof rawAutosave === "string" ? normalizeWindowsPath(rawAutosave) : null;
    if (n === null || !n.ok || n.isUnc || n.path !== rawAutosave) return { ok: false, message: "autosaveFolder must be a canonical local path." };
    autosaveFolder = n.path;
  }
  return { ok: true, value: { schemaVersion: 1, pinnedFolders: pinned.value, recentFiles: recent.value, trustedFolders: trusted.value, autosaveFolder } };
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** Put `path` first and drop any earlier copy (paths compare ignoring case), keeping at most `max`. */
function moveToFront(list: readonly string[], path: string, max: number): readonly string[] {
  return [path, ...list.filter((p) => !same(p, path))].slice(0, max);
}

export function pinFolder(w: WorkspaceSettings, folder: string): WorkspaceSettings {
  if (w.pinnedFolders.some((p) => same(p, folder))) return w;
  if (w.pinnedFolders.length >= MAX_PINNED_FOLDERS) return w;
  return { ...w, pinnedFolders: [...w.pinnedFolders, folder] };
}

export function unpinFolder(w: WorkspaceSettings, folder: string): WorkspaceSettings {
  return { ...w, pinnedFolders: w.pinnedFolders.filter((p) => !same(p, folder)) };
}

/** Record a file the person opened or saved: it becomes the newest recent file and its folder becomes trusted. */
export function noteFileUsed(w: WorkspaceSettings, file: string): WorkspaceSettings {
  return { ...w, recentFiles: moveToFront(w.recentFiles, file, MAX_RECENT_FILES), trustedFolders: moveToFront(w.trustedFolders, parentOf(file), MAX_TRUSTED_FOLDERS) };
}

export function clearRecent(w: WorkspaceSettings): WorkspaceSettings {
  return w.recentFiles.length === 0 ? w : { ...w, recentFiles: [] };
}

export function forgetRecent(w: WorkspaceSettings, file: string): WorkspaceSettings {
  return { ...w, recentFiles: w.recentFiles.filter((p) => !same(p, file)) };
}

/** True when `path` is inside a pinned or trusted folder. `path` must be canonical. */
export function isPathAllowed(w: WorkspaceSettings, path: string): boolean {
  return [...w.pinnedFolders, ...w.trustedFolders].some((folder) => isInside(folder, path));
}
