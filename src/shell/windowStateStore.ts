/** window.json: the size and position of the window when it closed. A missing or damaged file means the default size. */

import { readJsonWithRecovery, writeJsonAtomic } from "../core/storage/jsonStore";
import type { Validation } from "../core/storage/jsonStore";
import type { FileSystemPort } from "../core/storage/ports";
import { readWindowState } from "../core/window/bounds";
import type { WindowState } from "../core/window/bounds";

export const WINDOW_FILE = "window.json";

interface WindowFile extends WindowState {
  readonly schemaVersion: 1;
}
function validateFile(raw: unknown): Validation<WindowFile> {
  const state = readWindowState(raw);
  return state === null ? { ok: false, message: "The window size is not valid." } : { ok: true, value: { schemaVersion: 1, ...state } };
}
const options = { supportedVersion: 1, validate: validateFile, keepBackups: 0 } as const;

export interface WindowStateStore {
  load(): Promise<WindowState | null>;
  save(state: WindowState): Promise<void>;
}

export function createWindowStateStore(fs: FileSystemPort, dataDir: string): WindowStateStore {
  const path = `${dataDir.replace(/[\\/]+$/, "")}\\${WINDOW_FILE}`;
  return {
    async load() {
      const r = await readJsonWithRecovery(fs, path, options);
      return r.ok ? r.value.value : null;
    },
    async save(state) {
      // A size that cannot be saved is no reason to keep the window open.
      await writeJsonAtomic(fs, path, { schemaVersion: 1, ...state }, options);
    },
  };
}
