/**
 * Watches the folders of open files and, when anything in them changes, tells the
 * window once. The signal carries no file names or contents: the window answers it
 * by asking the shell to compare its open files with what it last read, and that
 * comparison remains the authority. The watcher only makes the notice quick.
 *
 * Watching the folder (not the file) is deliberate: many editors save by writing a
 * new file and renaming it over the old one, which a single-file watch can lose.
 * Windows watchers can also miss or repeat events, so the app keeps a slow check
 * running as well.
 */

import type { FSWatcher } from "node:fs";

/** The part of `fs.watch` this needs, so tests can supply a fake. */
export type WatchFolder = (folder: string, onEvent: () => void, onError: () => void) => Pick<FSWatcher, "close">;

export interface FolderWatcher {
  /** Start watching a folder (once; asking again is harmless). A folder that cannot be watched is skipped. */
  watchFolder(folder: string): void;
  close(): void;
}

export const MAX_WATCHED_FOLDERS = 100;
/** Events within this many milliseconds are reported as one. */
export const QUIET_MS = 250;

export function createFolderWatcher(
  watch: WatchFolder,
  onChange: () => void,
  options: { readonly quietMs?: number; readonly setTimer?: typeof setTimeout; readonly clearTimer?: typeof clearTimeout } = {},
): FolderWatcher {
  const quietMs = options.quietMs ?? QUIET_MS;
  const setTimer = options.setTimer ?? setTimeout;
  const clearTimer = options.clearTimer ?? clearTimeout;
  const watched = new Map<string, Pick<FSWatcher, "close">>();
  let pending: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  const signal = (): void => {
    if (closed || pending !== null) return;
    pending = setTimer(() => {
      pending = null;
      if (!closed) onChange();
    }, quietMs);
  };

  return {
    watchFolder(folder) {
      const key = folder.toLowerCase();
      if (closed || watched.has(key) || watched.size >= MAX_WATCHED_FOLDERS) return;
      try {
        const handle = watch(folder, signal, () => {
          // The folder went away or the watcher failed: forget it, so it can be watched again later.
          watched.get(key)?.close();
          watched.delete(key);
          signal();
        });
        watched.set(key, handle);
      } catch {
        // Not watchable (missing, no permission): the slow check still covers it.
      }
    },
    close() {
      closed = true;
      if (pending !== null) clearTimer(pending);
      pending = null;
      for (const handle of watched.values()) handle.close();
      watched.clear();
    },
  };
}
