/**
 * session.json: which tabs were open. Stored with the crash-safe JSON store (temp
 * file, flush, rename, up to 5 backups). It holds no query text and no results.
 */

import { validateRequest } from "../core/ipc/contracts";
import type { SessionState } from "../core/ipc/contracts";
import type { FileSystemPort } from "../core/storage/ports";
import { readJsonWithRecovery, writeJsonAtomic } from "../core/storage/jsonStore";
import type { Validation } from "../core/storage/jsonStore";

export const SESSION_FILE = "session.json";
const KEEP_BACKUPS = 5;

/** Reuse the IPC rules for the session shape, so the file can never hold more than the window may send. */
const validateSession = (raw: unknown): Validation<SessionState> => {
  const r = validateRequest("saveSession", { session: raw });
  return r.ok ? { ok: true, value: r.value.session } : { ok: false, message: r.message };
};
const options = { supportedVersion: 1, validate: validateSession, keepBackups: KEEP_BACKUPS } as const;
/** The session changes with each move of the cursor. A backup of every change would leave five copies of the last seconds. */
const BACKUP_INTERVAL_MS = 5 * 60_000;

export type SessionStoreResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

export interface SessionStore {
  /** The saved session, or null when there is none yet. A damaged file falls back to the newest valid backup. */
  load(): Promise<SessionStoreResult<SessionState | null>>;
  save(session: SessionState): Promise<SessionStoreResult<null>>;
}

export function createSessionStore(fs: FileSystemPort, dataDir: string, onNote: (text: string) => void = () => undefined, nowMs?: () => number): SessionStore {
  const path = `${dataDir.replace(/[\\/]+$/, "")}\\${SESSION_FILE}`;
  return {
    async load() {
      const r = await readJsonWithRecovery(fs, path, options);
      if (r.ok) {
        if (r.value.recoveredFrom !== null) onNote("SQL Sight could not read the list of open tabs. It uses the last backup. Some tabs can be missing.");
        return { ok: true, value: r.value.value };
      }
      if (r.error.kind === "missing") return { ok: true, value: null };
      if (r.error.kind === "unsupported_version") {
        return { ok: false, message: "The saved session was written by a newer version of SQL Sight." };
      }
      return { ok: false, message: "The saved session could not be read." };
    },
    async save(session) {
      const r = await writeJsonAtomic(fs, path, session, nowMs === undefined ? options : { ...options, backupInterval: { ms: BACKUP_INTERVAL_MS, nowMs } });
      return r.ok ? { ok: true, value: null } : { ok: false, message: "The session could not be saved." };
    },
  };
}
