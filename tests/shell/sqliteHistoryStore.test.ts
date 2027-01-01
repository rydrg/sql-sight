import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHistoryService } from "../../src/core/history/history";
import { escapeLike, openSqliteHistoryStore } from "../../src/shell/sqliteHistoryStore";

const e = (sql: string, executedAt: string, env = "env-a", rowCount: number | null = 3) => ({
  environmentId: env,
  sql,
  rowCount,
  durationMs: 10,
  tabId: null as string | null,
  executedAt,
});

describe("sqlite history store (in memory)", () => {
  it("inserts and lists newest first, keeping null row counts", () => {
    const s = openSqliteHistoryStore(":memory:");
    s.insert(e("select 1", "2026-01-01T00:00:00.000Z"));
    const id = s.insert(e("select 2", "2026-01-02T00:00:00.000Z", "env-b", null));
    expect(id).toBe(2);
    expect(s.list({ limit: 10, offset: 0 })).toEqual([
      { id: 2, environmentId: "env-b", tabId: null, sql: "select 2", rowCount: null, durationMs: 10, executedAt: "2026-01-02T00:00:00.000Z" },
      { id: 1, environmentId: "env-a", tabId: null, sql: "select 1", rowCount: 3, durationMs: 10, executedAt: "2026-01-01T00:00:00.000Z" },
    ]);
    expect(s.count()).toBe(2);
  });
  it("filters by environment and by literal text, and pages", () => {
    const s = openSqliteHistoryStore(":memory:");
    s.insert(e("select 100% from t", "2026-01-01T00:00:00.000Z"));
    s.insert(e("select a_b from t", "2026-01-02T00:00:00.000Z", "env-b"));
    s.insert(e("select axb from t", "2026-01-03T00:00:00.000Z"));
    expect(s.list({ environmentId: "env-b", limit: 10, offset: 0 })).toHaveLength(1);
    expect(s.list({ text: "100%", limit: 10, offset: 0 }).map((r) => r.sql)).toEqual(["select 100% from t"]);
    expect(s.list({ text: "a_b", limit: 10, offset: 0 }).map((r) => r.sql)).toEqual(["select a_b from t"]);
    expect(s.list({ text: "SELECT", limit: 1, offset: 1 }).map((r) => r.sql)).toEqual(["select a_b from t"]);
    expect(s.list({ text: "\\", limit: 10, offset: 0 })).toEqual([]);
  });
  it("treats hostile text as data", () => {
    const s = openSqliteHistoryStore(":memory:");
    const evil = "x'); DROP TABLE history; --";
    s.insert(e(evil, "2026-01-01T00:00:00.000Z", "e'; DELETE FROM history; --"));
    expect(s.list({ text: evil, limit: 10, offset: 0 })[0]?.sql).toBe(evil);
    expect(s.count()).toBe(1);
  });
  it("deletes by age, trims to newest, removes one and clears", () => {
    const s = openSqliteHistoryStore(":memory:");
    for (let i = 1; i <= 5; i++) s.insert(e(`select ${String(i)}`, `2026-01-0${String(i)}T00:00:00.000Z`));
    expect(s.deleteOlderThan("2026-01-02T00:00:00.000Z")).toBe(1);
    expect(s.trimToNewest(3)).toBe(1);
    expect(s.list({ limit: 10, offset: 0 }).map((r) => r.sql)).toEqual(["select 5", "select 4", "select 3"]);
    expect(s.deleteById(5)).toBe(true);
    expect(s.deleteById(5)).toBe(false);
    s.clear();
    expect(s.count()).toBe(0);
  });
  it("works under the core history service", () => {
    const s = openSqliteHistoryStore(":memory:");
    const svc = createHistoryService(s, { nowIso: () => "2026-12-15T10:00:00.000Z" }, { enabled: true, maxEntries: 2, retentionDays: null });
    for (const q of ["select 1", "select 2", "select 3"]) svc.record({ environmentId: "e", sql: q, rowCount: 1, durationMs: 1 });
    expect(s.count()).toBe(2);
  });
  it("escapes LIKE wildcards", () => {
    expect(escapeLike("a%b_c\\d")).toBe("a\\%b\\_c\\\\d");
  });
});

describe("sqlite history store (file)", () => {
  let dir = "";
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "sqlsight-db-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
  });
  it("uses WAL mode and keeps data across reopen", async () => {
    const p = join(dir, "history.db");
    const a = openSqliteHistoryStore(p);
    a.insert(e("select 1", "2026-01-01T00:00:00.000Z"));
    expect(await readdir(dir)).toContain("history.db-wal");
    a.close();
    const raw = new DatabaseSync(p);
    expect(raw.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    raw.close();
    const b = openSqliteHistoryStore(p);
    expect(b.count()).toBe(1);
    b.close();
  });
  it("stores only the declared columns", () => {
    const p = join(dir, "history.db");
    openSqliteHistoryStore(p).close();
    const raw = new DatabaseSync(p);
    const cols = raw.prepare("PRAGMA table_info(history)").all().map((c) => String(c["name"]));
    raw.close();
    expect(cols).toEqual(["id", "environment_id", "tab_id", "sql_text", "row_count", "duration_ms", "executed_at"]);
  });
  it("refuses a database from a newer version", () => {
    const p = join(dir, "history.db");
    const raw = new DatabaseSync(p);
    raw.exec("PRAGMA user_version = 99");
    raw.close();
    expect(() => openSqliteHistoryStore(p)).toThrow(/newer version/);
  });
});

describe("sqlite history store: tabs", () => {
  it("lists and deletes the entries of one tab only", () => {
    const s = openSqliteHistoryStore(":memory:");
    s.insert({ ...e("select 1", "2026-01-01T00:00:00.000Z"), tabId: "tab-a" });
    s.insert({ ...e("select 2", "2026-01-02T00:00:00.000Z"), tabId: "tab-b" });
    s.insert({ ...e("select 3", "2026-01-03T00:00:00.000Z"), tabId: "tab-a" });
    expect(s.list({ tabId: "tab-a", limit: 10, offset: 0 }).map((r) => r.sql)).toEqual(["select 3", "select 1"]);
    expect(s.deleteByTab("tab-a")).toBe(2);
    expect(s.list({ limit: 10, offset: 0 }).map((r) => r.sql)).toEqual(["select 2"]);
    expect(s.deleteByTab("nobody")).toBe(0);
    s.close();
  });
  it("upgrades a version 1 database: old entries stay and belong to no tab", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sqlsight-hist-"));
    try {
      const p = join(dir, "history.db");
      const old = new DatabaseSync(p);
      old.exec("CREATE TABLE history (id INTEGER PRIMARY KEY AUTOINCREMENT, environment_id TEXT NOT NULL, sql_text TEXT NOT NULL, row_count INTEGER, duration_ms INTEGER NOT NULL, executed_at TEXT NOT NULL)");
      old.exec("INSERT INTO history (environment_id, sql_text, row_count, duration_ms, executed_at) VALUES ('env-a', 'select 9', 1, 5, '2026-01-01T00:00:00.000Z')");
      old.exec("PRAGMA user_version = 1");
      old.close();
      const s = openSqliteHistoryStore(p);
      expect(s.list({ limit: 10, offset: 0 })).toMatchObject([{ sql: "select 9", tabId: null }]);
      s.insert({ ...e("select 10", "2026-01-02T00:00:00.000Z"), tabId: "tab-a" });
      expect(s.list({ tabId: "tab-a", limit: 10, offset: 0 })).toHaveLength(1);
      s.close();
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
    }
  });
});

describe("deleted history", () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "sqlsight-erase-"));
  });
  afterEach(async () => {
    await rm(folder, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
  });
  /** Everything in the database files, also the parts that SQLite no longer uses. */
  const bytes = async (): Promise<string> => (await Promise.all((await readdir(folder)).map((name) => readFile(join(folder, name), "latin1")))).join("");
  const DAY = "2026-01-01T00:00:00.000Z";
  const long = (word: string): string => `select ${word} from t where x in (${"1234567890,".repeat(900)}0)`;

  it.each<[string, (s: ReturnType<typeof openSqliteHistoryStore>) => unknown]>([
    ["when a tab closes", (s) => s.deleteByTab("gone")],
    ["when one entry is deleted", (s) => s.deleteById(1)],
    ["when it is too old", (s) => s.deleteOlderThan("2026-01-01T12:00:00.000Z")],
    ["when there are too many entries", (s) => s.trimToNewest(1)],
    ["when all is deleted", (s) => { s.clear(); }],
  ])("leaves no text in the files %s", async (name, erase) => {
    const s = openSqliteHistoryStore(join(folder, "history.db"));
    s.insert({ ...e(long("secret_word"), DAY), tabId: "gone" });
    s.insert({ ...e("select kept_word from t", "2026-01-02T00:00:00.000Z"), tabId: "open" });
    expect(await bytes()).toContain("secret_word");
    erase(s);
    // The app is still open here: the text must be gone at once, not only after it closes.
    expect(await bytes()).not.toContain("secret_word");
    if (name !== "when all is deleted") expect(s.list({ limit: 9, offset: 0 }).map((r) => r.sql)).toEqual(["select kept_word from t"]);
    s.close();
  });

  it("removes the text that an earlier version left, one time", async () => {
    const path = join(folder, "history.db");
    openSqliteHistoryStore(path).close();
    const old = new DatabaseSync(path);
    old.exec("PRAGMA secure_delete = OFF; PRAGMA application_id = 0");
    old.prepare("INSERT INTO history (environment_id, sql_text, duration_ms, executed_at) VALUES ('a', ?, 1, ?)").run(long("secret_word"), DAY);
    old.exec("DELETE FROM history");
    old.close();
    expect(await bytes()).toContain("secret_word");
    const s = openSqliteHistoryStore(path);
    expect(await bytes()).not.toContain("secret_word");
    s.close();
  });
});
