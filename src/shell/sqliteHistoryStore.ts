/**
 * SQLite adapter for the history store (shell layer), using the SQLite that is
 * built into Node and Electron. WAL mode; every value goes in as a bound
 * parameter, never joined into the SQL text.
 */

import { DatabaseSync } from "node:sqlite";
import type { HistoryEntry, HistoryFilter, HistoryStore } from "../core/history/history";

const SCHEMA_VERSION = 2;
/** Set on a database that holds no text of deleted entries. It is not a new schema, so earlier versions can still open the file. */
const ERASED_MARK = 1;

function toEntry(r: Readonly<Record<string, unknown>>): HistoryEntry {
  return {
    id: Number(r["id"]),
    environmentId: String(r["environment_id"]),
    tabId: typeof r["tab_id"] === "string" ? r["tab_id"] : null,
    sql: String(r["sql_text"]),
    rowCount: r["row_count"] === null ? null : Number(r["row_count"]),
    durationMs: Number(r["duration_ms"]),
    executedAt: String(r["executed_at"]),
  };
}

/** Escape LIKE wildcards so the search text is matched literally. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export interface SqliteHistoryStore extends HistoryStore {
  close(): void;
}

/** Open (or create) the history database. `path` may be ":memory:" in tests. */
export function openSqliteHistoryStore(path: string): SqliteHistoryStore {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  // Without this, the text of a deleted query stays in the file until something else is written there.
  db.exec("PRAGMA secure_delete = ON");
  const version = db.prepare("PRAGMA user_version").get();
  const current = Number(version?.["user_version"] ?? 0);
  if (current > SCHEMA_VERSION) {
    db.close();
    throw new Error("The history database was written by a newer version of the app.");
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      environment_id TEXT NOT NULL,
      tab_id TEXT,
      sql_text TEXT NOT NULL,
      row_count INTEGER,
      duration_ms INTEGER NOT NULL,
      executed_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS history_by_time ON history (executed_at DESC, id DESC);
  `);
  // A version 1 database has no tab column yet; its old entries belong to no tab.
  if (current === 1) db.exec("ALTER TABLE history ADD COLUMN tab_id TEXT");
  db.exec("CREATE INDEX IF NOT EXISTS history_by_tab ON history (tab_id)");
  db.exec(`PRAGMA user_version = ${String(SCHEMA_VERSION)}`);

  /** The write-ahead log also holds the text, so it is emptied after each deletion. */
  const emptyLog = (): void => {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  };
  const erased = (changes: number | bigint): number => {
    if (changes > 0) emptyLog();
    return Number(changes);
  };
  if (db.prepare("PRAGMA application_id").get()?.["application_id"] !== ERASED_MARK) {
    // Versions before this one left deleted text behind.
    db.exec("VACUUM");
    db.exec(`PRAGMA application_id = ${String(ERASED_MARK)}`);
    emptyLog();
  }

  const insert = db.prepare(
    "INSERT INTO history (environment_id, tab_id, sql_text, row_count, duration_ms, executed_at) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const count = db.prepare("SELECT COUNT(*) AS n FROM history");
  const olderThan = db.prepare("DELETE FROM history WHERE executed_at < ?");
  // Walks the time index past the newest `keep` rows and deletes the rest, without building a large id list.
  const trim = db.prepare(
    "DELETE FROM history WHERE id IN (SELECT id FROM history ORDER BY executed_at DESC, id DESC LIMIT -1 OFFSET ?)",
  );
  const byId = db.prepare("DELETE FROM history WHERE id = ?");
  const byTab = db.prepare("DELETE FROM history WHERE tab_id = ?");
  const wipe = db.prepare("DELETE FROM history");

  return {
    insert(entry) {
      const result = insert.run(entry.environmentId, entry.tabId, entry.sql, entry.rowCount, entry.durationMs, entry.executedAt);
      return Number(result.lastInsertRowid);
    },
    list(filter: HistoryFilter) {
      const where: string[] = [];
      const params: (string | number)[] = [];
      if (filter.environmentId !== undefined) {
        where.push("environment_id = ?");
        params.push(filter.environmentId);
      }
      if (filter.tabId !== undefined) {
        where.push("tab_id = ?");
        params.push(filter.tabId);
      }
      if (filter.text !== undefined && filter.text !== "") {
        where.push("sql_text LIKE ? ESCAPE '\\'");
        params.push(`%${escapeLike(filter.text)}%`);
      }
      const clause = where.length === 0 ? "" : ` WHERE ${where.join(" AND ")}`;
      const rows = db
        .prepare(`SELECT * FROM history${clause} ORDER BY executed_at DESC, id DESC LIMIT ? OFFSET ?`)
        .all(...params, filter.limit, filter.offset);
      return rows.map(toEntry);
    },
    count() {
      const row = count.get();
      return Number(row?.["n"] ?? 0);
    },
    deleteOlderThan: (iso) => erased(olderThan.run(iso).changes),
    trimToNewest: (keep) => erased(trim.run(keep).changes),
    deleteById: (id) => erased(byId.run(id).changes) > 0,
    deleteByTab: (tabId) => erased(byTab.run(tabId).changes),
    clear() {
      erased(wipe.run().changes);
    },
    close() {
      db.close();
    },
  };
}
