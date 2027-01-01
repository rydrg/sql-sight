/**
 * Query history. Pure logic: the rules for what is stored, how long it is
 * kept, and the switch that turns it off. The database itself sits behind
 * `HistoryStore`, implemented in the shell.
 *
 * Only these fields are ever stored: query text, environment ID, the ID of the tab
 * that ran it, time, row count and duration. A tab's entries are removed when the tab closes. Result rows, error text, passwords and tenant URLs have no place
 * in an entry, and `record` copies the known fields one by one so anything extra
 * a caller passes is dropped.
 */

export interface Clock {
  /** Current time as an ISO 8601 UTC string, e.g. 2026-12-15T10:00:00.000Z. */
  nowIso(): string;
}

export interface NewHistoryEntry {
  readonly environmentId: string;
  readonly sql: string;
  /** Rows returned, or null when the query failed or was cancelled. */
  readonly rowCount: number | null;
  readonly durationMs: number;
  /** The tab that ran the query. Its entries are deleted when that tab is closed. */
  readonly tabId?: string | null;
}

export interface HistoryEntry extends Omit<NewHistoryEntry, "tabId"> {
  readonly id: number;
  readonly executedAt: string;
  readonly tabId: string | null;
}

export interface HistoryFilter {
  readonly environmentId?: string;
  /** Only the entries of this tab. */
  readonly tabId?: string;
  /** Case-insensitive text to find inside the query. */
  readonly text?: string;
  readonly limit: number;
  readonly offset: number;
}

/** Storage port. Implemented over SQLite (WAL, parameterized queries) in the shell. */
export interface HistoryStore {
  insert(entry: Omit<HistoryEntry, "id">): number;
  /** Newest first. */
  list(filter: HistoryFilter): HistoryEntry[];
  count(): number;
  /** Delete entries executed before the given time. Returns how many were removed. */
  deleteOlderThan(isoTime: string): number;
  /** Keep only the newest `keep` entries. Returns how many were removed. */
  trimToNewest(keep: number): number;
  deleteById(id: number): boolean;
  /** Delete every entry of one tab. Returns how many were removed. */
  deleteByTab(tabId: string): number;
  clear(): void;
}

export interface HistorySettings {
  readonly enabled: boolean;
  /** Most entries kept. */
  readonly maxEntries: number;
  /** Entries older than this many days are removed. Null keeps them until the count limit. */
  readonly retentionDays: number | null;
}

export const DEFAULT_HISTORY_SETTINGS: HistorySettings = { enabled: true, maxEntries: 1000, retentionDays: 90 };
export const MAX_HISTORY_ENTRIES = 100_000;
export const MAX_RETENTION_DAYS = 3650;
export const MAX_HISTORY_SQL_CHARS = 200_000;
export const MAX_PAGE_SIZE = 500;

export type HistoryProblem =
  | { readonly code: "invalid_entry"; readonly message: string }
  | { readonly code: "invalid_settings"; readonly message: string }
  | { readonly code: "invalid_filter"; readonly message: string };

export type HistoryResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: HistoryProblem };

const fail = <T>(code: HistoryProblem["code"], message: string): HistoryResult<T> => ({ ok: false, error: { code, message } });
const isCount = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

export function validateSettings(settings: HistorySettings): HistoryResult<HistorySettings> {
  const { enabled, maxEntries, retentionDays } = settings;
  if (typeof enabled !== "boolean") return fail("invalid_settings", "History on/off must be true or false.");
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > MAX_HISTORY_ENTRIES) {
    return fail("invalid_settings", `Keep between 1 and ${String(MAX_HISTORY_ENTRIES)} history entries.`);
  }
  if (retentionDays !== null && (!Number.isSafeInteger(retentionDays) || retentionDays < 1 || retentionDays > MAX_RETENTION_DAYS)) {
    return fail("invalid_settings", `Keep history for between 1 and ${String(MAX_RETENTION_DAYS)} days, or leave the limit off.`);
  }
  return { ok: true, value: { enabled, maxEntries, retentionDays } };
}

/** The history settings as kept in history-settings.json. */
export interface StoredHistorySettings extends HistorySettings {
  readonly schemaVersion: 1;
}
export const HISTORY_SETTINGS_SCHEMA_VERSION = 1;

/** Check a parsed history-settings.json. Anything unexpected is refused, so a damaged file falls back to the defaults. */
export function validateStoredSettings(raw: unknown): { readonly ok: true; readonly value: StoredHistorySettings } | { readonly ok: false; readonly message: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, message: "The history settings are not an object." };
  const o = raw as Record<string, unknown>;
  const keys = Object.keys(o).sort().join(",");
  if (keys !== "enabled,maxEntries,retentionDays,schemaVersion") return { ok: false, message: "The history settings have unexpected fields." };
  if (o["schemaVersion"] !== 1) return { ok: false, message: "The history settings version is not supported." };
  const checked = validateSettings({ enabled: o["enabled"] as boolean, maxEntries: o["maxEntries"] as number, retentionDays: o["retentionDays"] as number | null });
  return checked.ok ? { ok: true, value: { schemaVersion: 1, ...checked.value } } : { ok: false, message: checked.error.message };
}

function cutoffIso(nowIso: string, days: number): string | null {
  const now = Date.parse(nowIso);
  if (Number.isNaN(now)) return null;
  return new Date(now - days * 86_400_000).toISOString();
}

/**
 * Store failures (a locked or full database) are thrown, not returned. History is a side
 * feature, so the shell must catch them and carry on without it rather than fail a query.
 */
export interface HistoryService {
  /** Store one entry. Returns the new id, or null when history is switched off. */
  record(entry: NewHistoryEntry): HistoryResult<number | null>;
  list(filter: HistoryFilter): HistoryResult<HistoryEntry[]>;
  remove(id: number): boolean;
  /** Delete everything one tab ran, for when the tab is closed. */
  removeTab(tabId: string): number;
  clear(): void;
  getSettings(): HistorySettings;
  /** Apply new settings and prune straight away. Turning history off keeps what is already stored. */
  updateSettings(settings: HistorySettings): HistoryResult<HistorySettings>;
}

export function createHistoryService(
  store: HistoryStore,
  clock: Clock,
  initial: HistorySettings = DEFAULT_HISTORY_SETTINGS,
): HistoryService {
  const first = validateSettings(initial);
  let settings = first.ok ? first.value : DEFAULT_HISTORY_SETTINGS;

  const prune = (): void => {
    if (settings.retentionDays !== null) {
      const cutoff = cutoffIso(clock.nowIso(), settings.retentionDays);
      if (cutoff !== null) store.deleteOlderThan(cutoff);
    }
    store.trimToNewest(settings.maxEntries);
  };

  return {
    record(entry) {
      if (!settings.enabled) return { ok: true, value: null };
      if (typeof entry.environmentId !== "string" || entry.environmentId.trim() === "") {
        return fail("invalid_entry", "A history entry needs an environment.");
      }
      if (typeof entry.sql !== "string" || entry.sql.trim() === "" || entry.sql.length > MAX_HISTORY_SQL_CHARS) {
        return fail("invalid_entry", "The query text is empty or too long to store.");
      }
      if (entry.rowCount !== null && !isCount(entry.rowCount)) return fail("invalid_entry", "The row count is not valid.");
      if (!isCount(entry.durationMs)) return fail("invalid_entry", "The duration is not valid.");
      const tabId = entry.tabId ?? null;
      if (tabId !== null && !/^[A-Za-z0-9_-]{1,64}$/.test(tabId)) return fail("invalid_entry", "The tab ID is not valid.");
      const id = store.insert({
        environmentId: entry.environmentId,
        sql: entry.sql,
        rowCount: entry.rowCount,
        durationMs: entry.durationMs,
        tabId,
        executedAt: clock.nowIso(),
      });
      prune();
      return { ok: true, value: id };
    },
    list(filter) {
      if (!Number.isSafeInteger(filter.limit) || filter.limit < 1 || filter.limit > MAX_PAGE_SIZE) {
        return fail("invalid_filter", `Ask for between 1 and ${String(MAX_PAGE_SIZE)} entries at a time.`);
      }
      if (!isCount(filter.offset)) return fail("invalid_filter", "The page offset is not valid.");
      return { ok: true, value: store.list(filter) };
    },
    remove: (id) => store.deleteById(id),
    removeTab: (tabId) => store.deleteByTab(tabId),
    clear: () => {
      store.clear();
    },
    getSettings: () => settings,
    updateSettings(next) {
      const checked = validateSettings(next);
      if (!checked.ok) return checked;
      settings = checked.value;
      prune();
      return checked;
    },
  };
}
