/**
 * environments.json: the list of tenants the person connects to, kept in memory
 * and written with the crash-safe JSON store whenever it changes. Passwords are
 * not here; they live in Windows Credential Manager under the environment's ID.
 *
 * If the file exists but cannot be read, the store stays read-only for the whole
 * run: saving would overwrite a file the person may still be able to repair.
 */

import { ENVIRONMENTS_SCHEMA_VERSION, MAX_ENVIRONMENTS, validateEnvironmentInput, validateEnvironmentsFile } from "../core/environments/environment";
import type { Environment, EnvironmentsFile } from "../core/environments/environment";
import { backupPath, readJsonWithRecovery, writeJsonAtomic } from "../core/storage/jsonStore";
import type { FileSystemPort } from "../core/storage/ports";

export const ENVIRONMENTS_FILE = "environments.json";
const options = { supportedVersion: ENVIRONMENTS_SCHEMA_VERSION, validate: validateEnvironmentsFile, keepBackups: 5 } as const;

/** What the person may change: everything but the ID, which is assigned once. */
export type EnvironmentFields = Omit<Environment, "id">;

export type StoreOutcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly kind: string; readonly message: string };

export interface EnvironmentStore {
  /** Read the file. `damaged` is true when a file exists but could not be read. */
  load(): Promise<{ readonly damaged: boolean }>;
  list(): readonly Environment[];
  get(id: string): Environment | undefined;
  /** Create (no id) or change (existing id) an environment. */
  save(input: EnvironmentFields & { readonly id?: string }): Promise<StoreOutcome<Environment>>;
  remove(id: string): Promise<StoreOutcome<null>>;
  /** Remove every environment, and the backups of the file, which still name them. Gives the environments removed. */
  removeAll(): Promise<StoreOutcome<readonly Environment[]>>;
}

export function createEnvironmentStore(fs: FileSystemPort, dataDir: string, newId: () => string): EnvironmentStore {
  const path = `${dataDir.replace(/[\\/]+$/, "")}\\${ENVIRONMENTS_FILE}`;
  let current: readonly Environment[] = [];
  let damaged = false;
  // Changes run one at a time, so two quick saves cannot write over each other.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };

  async function persist(next: readonly Environment[]): Promise<StoreOutcome<null>> {
    const file: EnvironmentsFile = { schemaVersion: ENVIRONMENTS_SCHEMA_VERSION, environments: next };
    const written = await writeJsonAtomic(fs, path, file, options);
    if (!written.ok) return { ok: false, kind: "io", message: "The environments could not be saved. Check that the data folder is writable." };
    current = next;
    return { ok: true, value: null };
  }

  const unreadable = { ok: false, kind: "environments_unreadable", message: "The environments file could not be read, so changes are turned off to protect it. Repair or remove the file, then restart." } as const;

  return {
    async load() {
      const loaded = await readJsonWithRecovery(fs, path, options);
      if (loaded.ok) {
        current = loaded.value.value.environments;
        damaged = false;
      } else {
        current = [];
        damaged = loaded.error.kind !== "missing";
      }
      return { damaged };
    },
    list: () => current,
    get: (id) => current.find((e) => e.id === id),

    save: (input) =>
      serial(async (): Promise<StoreOutcome<Environment>> => {
        if (damaged) return unreadable;
        const existing = input.id === undefined ? undefined : current.find((e) => e.id === input.id);
        if (input.id !== undefined && existing === undefined) return { ok: false, kind: "not_found", message: "That environment no longer exists." };
        const environment = { ...input, id: input.id ?? newId() };
        const checked = validateEnvironmentInput(environment);
        if (!checked.ok) return { ok: false, kind: "invalid", message: checked.message };
        if (existing === undefined && current.length >= MAX_ENVIRONMENTS) {
          return { ok: false, kind: "too_many", message: `At most ${String(MAX_ENVIRONMENTS)} environments are allowed.` };
        }
        const sameName = current.some((e) => e.id !== checked.value.id && e.name.trim().toLowerCase() === checked.value.name.trim().toLowerCase());
        if (sameName) return { ok: false, kind: "duplicate_name", message: "Another environment already has that name." };
        const next = existing === undefined ? [...current, checked.value] : current.map((e) => (e.id === checked.value.id ? checked.value : e));
        const written = await persist(next);
        return written.ok ? { ok: true, value: checked.value } : written;
      }),

    remove: (id) =>
      serial(async (): Promise<StoreOutcome<null>> => {
        if (damaged) return unreadable;
        if (!current.some((e) => e.id === id)) return { ok: false, kind: "not_found", message: "That environment no longer exists." };
        return persist(current.filter((e) => e.id !== id));
      }),

    removeAll: () =>
      serial(async (): Promise<StoreOutcome<readonly Environment[]>> => {
        if (damaged) return unreadable;
        const removed = current;
        const written = await persist([]);
        if (!written.ok) return written;
        for (let n = 1; n <= options.keepBackups; n += 1) await fs.remove(backupPath(path, n)).catch(() => undefined);
        return { ok: true, value: removed };
      }),
  };
}
