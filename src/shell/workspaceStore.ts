/**
 * settings.json: pinned folders, recent files and trusted folders, kept in memory
 * and written with the crash-safe JSON store whenever they change.
 *
 * If the file exists but cannot be read, the app still works with the lists in
 * memory, but nothing is written, so a file the person may repair is never overwritten.
 */

import { EMPTY_WORKSPACE, WORKSPACE_SCHEMA_VERSION, validateWorkspace } from "../core/workspace/workspace";
import type { WorkspaceSettings } from "../core/workspace/workspace";
import { readJsonWithRecovery, writeJsonAtomic } from "../core/storage/jsonStore";
import type { FileSystemPort } from "../core/storage/ports";

export const WORKSPACE_FILE = "settings.json";
const options = { supportedVersion: WORKSPACE_SCHEMA_VERSION, validate: validateWorkspace, keepBackups: 5 } as const;

export interface WorkspaceStore {
  /** Read the file. `damaged` is true when a file exists but could not be read. */
  load(): Promise<{ readonly damaged: boolean }>;
  get(): WorkspaceSettings;
  /** Apply a change and write it. Resolves false when the write failed; the change still applies in memory. */
  update(change: (current: WorkspaceSettings) => WorkspaceSettings): Promise<boolean>;
}

export function createWorkspaceStore(fs: FileSystemPort, dataDir: string): WorkspaceStore {
  const path = `${dataDir.replace(/[\\/]+$/, "")}\\${WORKSPACE_FILE}`;
  let current: WorkspaceSettings = EMPTY_WORKSPACE;
  let damaged = false;
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };

  return {
    async load() {
      const loaded = await readJsonWithRecovery(fs, path, options);
      if (loaded.ok) {
        current = loaded.value.value;
        damaged = false;
      } else {
        current = EMPTY_WORKSPACE;
        damaged = loaded.error.kind !== "missing";
      }
      return { damaged };
    },
    get: () => current,
    update: (change) =>
      serial(async () => {
        current = change(current);
        if (damaged) return false;
        const written = await writeJsonAtomic(fs, path, current, options);
        return written.ok;
      }),
  };
}
