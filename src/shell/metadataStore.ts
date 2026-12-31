/**
 * The names cache: table and view names per environment and application, columns
 * of the tables looked at, and the metadata settings. Names only, never rows.
 * Each file is written with the crash-safe JSON store. A missing or damaged file
 * is treated as empty: the cache can always be rebuilt from the tenant.
 */

import { APPLICATION_IDS, DEFAULT_METADATA_SETTINGS, MAX_COLUMN_NAMES, MAX_TABLE_NAMES, usableColumns, usableNames, validateMetadataSettings } from "../core/metadata/names";
import type { ApplicationId, MetadataSettings } from "../core/metadata/names";
import { readJsonWithRecovery, writeJsonAtomic } from "../core/storage/jsonStore";
import type { Validation } from "../core/storage/jsonStore";
import type { FileSystemPort } from "../core/storage/ports";

/** Most tables whose columns are kept per environment. The oldest are dropped first. */
export const MAX_CACHED_COLUMN_TABLES = 40_000;
const ENV_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The names loaded for one application of one environment. */
export interface ApplicationCache {
  readonly id: ApplicationId;
  readonly loadedAt: string;
  readonly tables: readonly string[];
  /** The names in `tables` that are views. Caches saved before this was recorded have none. */
  readonly views?: readonly string[];
}

export interface MetadataStore {
  loadApplications(environmentId: string): Promise<readonly ApplicationCache[]>;
  /** Replace one application's names. The other applications are left as they are. */
  saveApplication(environmentId: string, cache: ApplicationCache): Promise<boolean>;
  loadColumns(environmentId: string, table: string): Promise<readonly string[] | null>;
  saveColumns(environmentId: string, table: string, columns: readonly string[]): Promise<boolean>;
  /** Save the columns of many tables in one write. Existing entries for the same tables are replaced. */
  saveColumnsMany(environmentId: string, entries: readonly { readonly table: string; readonly columns: readonly string[] }[]): Promise<boolean>;
  /** How many tables and views have their columns saved. */
  columnTableCount(environmentId: string): Promise<number>;
  /** Forget everything cached for an environment (when it is deleted). */
  clear(environmentId: string): Promise<void>;
  loadSettings(): Promise<MetadataSettings>;
  saveSettings(settings: MetadataSettings): Promise<boolean>;
}

interface TablesFile {
  readonly schemaVersion: 2;
  readonly applications: readonly ApplicationCache[];
}
interface ColumnsFile {
  readonly schemaVersion: 1;
  /** A list of entries, not a map: a table can be named like a forbidden key (TOKEN) and the store refuses those as keys. */
  readonly entries: readonly { readonly table: string; readonly columns: readonly string[] }[];
}
interface SettingsFile extends MetadataSettings {
  readonly schemaVersion: 2;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function validateTables(raw: unknown): Validation<TablesFile> {
  const bad = { ok: false as const, message: "The table cache is not valid." };
  if (!isObject(raw) || raw["schemaVersion"] !== 2 || !Array.isArray(raw["applications"]) || raw["applications"].length > APPLICATION_IDS.length) return bad;
  const applications: ApplicationCache[] = [];
  for (const item of raw["applications"] as unknown[]) {
    if (!isObject(item) || typeof item["loadedAt"] !== "string" || Number.isNaN(Date.parse(item["loadedAt"])) || !Array.isArray(item["tables"]) || item["tables"].length > MAX_TABLE_NAMES) return bad;
    const id = APPLICATION_IDS.find((known) => known === item["id"]);
    if (id === undefined || applications.some((a) => a.id === id)) return bad;
    // Re-filter on load, so a hand-edited file can never feed odd text into suggestions.
    const tables = usableNames(item["tables"] as unknown[]);
    const rawViews = item["views"];
    const known = new Set(tables);
    const views = Array.isArray(rawViews) && rawViews.length <= MAX_TABLE_NAMES ? usableNames(rawViews as unknown[]).filter((v) => known.has(v)) : [];
    applications.push({ id, loadedAt: item["loadedAt"], tables, views });
  }
  return { ok: true, value: { schemaVersion: 2, applications } };
}

function validateColumns(raw: unknown): Validation<ColumnsFile> {
  if (!isObject(raw) || raw["schemaVersion"] !== 1 || !Array.isArray(raw["entries"]) || raw["entries"].length > MAX_CACHED_COLUMN_TABLES) {
    return { ok: false, message: "The column cache is not valid." };
  }
  const entries: ColumnsFile["entries"][number][] = [];
  for (const item of raw["entries"] as unknown[]) {
    if (!isObject(item) || typeof item["table"] !== "string" || !Array.isArray(item["columns"]) || item["columns"].length > MAX_COLUMN_NAMES) return { ok: false, message: "The column cache is not valid." };
    entries.push({ table: item["table"], columns: usableColumns(item["columns"] as unknown[]) });
  }
  return { ok: true, value: { schemaVersion: 1, entries } };
}

function validateSettingsFile(raw: unknown): Validation<SettingsFile> {
  if (!isObject(raw) || raw["schemaVersion"] !== 2) return { ok: false, message: "The metadata settings version is not supported." };
  const checked = validateMetadataSettings(Object.fromEntries(Object.entries(raw).filter(([key]) => key !== "schemaVersion")));
  return checked.ok ? { ok: true, value: { schemaVersion: 2, ...checked.value } } : checked;
}

const tablesOptions = { supportedVersion: 2, validate: validateTables, keepBackups: 0 } as const;
const columnsOptions = { supportedVersion: 1, validate: validateColumns, keepBackups: 0 } as const;
const settingsOptions = { supportedVersion: 2, validate: validateSettingsFile, keepBackups: 2 } as const;

export function createMetadataStore(fs: FileSystemPort, dataDir: string): MetadataStore {
  const root = dataDir.replace(/[\\/]+$/, "");
  const folder = `${root}\\metadata`;
  const safeId = (id: string): boolean => ENV_ID.test(id);
  const tablesPath = (id: string): string => `${folder}\\${id}.tables.json`;
  const columnsPath = (id: string): string => `${folder}\\${id}.columns.json`;
  const settingsPath = `${root}\\metadata-settings.json`;
  // One write at a time per store, so two updates cannot overwrite each other.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };

  async function readApplications(id: string): Promise<readonly ApplicationCache[]> {
    const r = await readJsonWithRecovery(fs, tablesPath(id), tablesOptions);
    return r.ok ? r.value.value.applications : [];
  }
  // The column file can be several megabytes: it is read once and kept, and kept in step with every write.
  const columnMemory = new Map<string, Map<string, readonly string[]>>();
  async function readColumnMap(id: string): Promise<Map<string, readonly string[]>> {
    const kept = columnMemory.get(id);
    if (kept !== undefined) return kept;
    const r = await readJsonWithRecovery(fs, columnsPath(id), columnsOptions);
    const map = new Map<string, readonly string[]>((r.ok ? r.value.value.entries : []).map((e) => [e.table, e.columns] as const));
    columnMemory.set(id, map);
    return map;
  }
  /** Write the map; the oldest entries (first in) are dropped past the limit. */
  async function writeColumnMap(id: string, map: Map<string, readonly string[]>): Promise<boolean> {
    await fs.makeDir(folder);
    const entries = [...map].slice(-MAX_CACHED_COLUMN_TABLES).map(([table, columns]) => ({ table, columns }));
    const written = (await writeJsonAtomic(fs, columnsPath(id), { schemaVersion: 1, entries }, columnsOptions)).ok;
    // After a failed write the next read starts again from the file.
    if (!written) columnMemory.delete(id);
    else columnMemory.set(id, new Map(entries.map((e) => [e.table, e.columns] as const)));
    return written;
  }

  return {
    async loadApplications(id) {
      return safeId(id) ? readApplications(id) : [];
    },
    saveApplication: (id, cache) =>
      serial(async () => {
        if (!safeId(id)) return false;
        await fs.makeDir(folder);
        const others = (await readApplications(id)).filter((a) => a.id !== cache.id);
        const applications = [...others, { id: cache.id, loadedAt: cache.loadedAt, tables: cache.tables, views: cache.views ?? [] }];
        return (await writeJsonAtomic(fs, tablesPath(id), { schemaVersion: 2, applications }, tablesOptions)).ok;
      }),
    async loadColumns(id, table) {
      if (!safeId(id)) return null;
      return (await readColumnMap(id)).get(table) ?? null;
    },
    saveColumns: (id, table, columns) =>
      serial(async () => {
        if (!safeId(id)) return false;
        const map = new Map(await readColumnMap(id));
        // Moved to the end, so it is the last to be dropped.
        map.delete(table);
        map.set(table, usableColumns(columns));
        return writeColumnMap(id, map);
      }),
    saveColumnsMany: (id, entries) =>
      serial(async () => {
        if (!safeId(id) || entries.length === 0) return safeId(id);
        const map = new Map(await readColumnMap(id));
        for (const entry of entries) {
          map.delete(entry.table);
          map.set(entry.table, usableColumns(entry.columns).slice(0, MAX_COLUMN_NAMES));
        }
        return writeColumnMap(id, map);
      }),
    async columnTableCount(id) {
      return safeId(id) ? (await readColumnMap(id)).size : 0;
    },
    clear: (id) =>
      serial(async () => {
        if (!safeId(id)) return;
        columnMemory.delete(id);
        for (const path of [tablesPath(id), columnsPath(id)]) {
          try {
            await fs.remove(path);
          } catch {
            // Nothing to remove, or it is locked: the cache is rebuilt from the tenant anyway.
          }
        }
      }),
    async loadSettings() {
      const r = await readJsonWithRecovery(fs, settingsPath, settingsOptions);
      return r.ok ? { applications: r.value.value.applications } : DEFAULT_METADATA_SETTINGS;
    },
    saveSettings: (settings) =>
      serial(async () => (await writeJsonAtomic(fs, settingsPath, { schemaVersion: 2, applications: settings.applications }, settingsOptions)).ok),
  };
}
