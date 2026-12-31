import { describe, expect, it } from "vitest";
import {
  createHistoryService,
  DEFAULT_HISTORY_SETTINGS,
  MAX_HISTORY_SQL_CHARS,
  validateSettings,
  type HistorySettings,
  type NewHistoryEntry,
} from "../../../src/core/history/history";
import { createMemoryHistoryStore } from "../../helpers/memoryHistory";

function setup(settings: HistorySettings = DEFAULT_HISTORY_SETTINGS) {
  const store = createMemoryHistoryStore();
  const time = { now: Date.parse("2026-12-15T10:00:00.000Z") };
  const clock = { nowIso: () => new Date(time.now).toISOString() };
  const service = createHistoryService(store, clock, settings);
  return { store, service, time };
}
const entry = (over: Partial<NewHistoryEntry> = {}): NewHistoryEntry => ({
  environmentId: "env-dev",
  sql: "select 1 from dual",
  rowCount: 1,
  durationMs: 120,
  ...over,
});
const DAY = 86_400_000;

describe("record", () => {
  it("stores exactly the allowed fields with the clock's time", () => {
    const { store, service } = setup();
    const r = service.record(entry());
    expect(r).toEqual({ ok: true, value: 1 });
    expect(store.rows).toEqual([
      { id: 1, environmentId: "env-dev", tabId: null, sql: "select 1 from dual", rowCount: 1, durationMs: 120, executedAt: "2026-12-15T10:00:00.000Z" },
    ]);
  });
  it("drops anything extra a caller passes, such as result rows or passwords", () => {
    const { store, service } = setup();
    const sneaky = { ...entry(), rows: [["secret"]], password: "p", tenantUrl: "https://x", error: "ORA-1" };
    service.record(sneaky);
    expect(Object.keys(store.rows[0] ?? {}).sort()).toEqual(["durationMs", "environmentId", "executedAt", "id", "rowCount", "sql", "tabId"]);
    expect(JSON.stringify(store.rows)).not.toMatch(/secret|password|tenant|ORA-1/);
  });
  it("keeps the tab that ran a query, and removes a tab's entries on request", () => {
    const { store, service } = setup();
    service.record(entry({ tabId: "tab-a" }));
    service.record(entry({ tabId: "tab-b" }));
    service.record(entry({ tabId: "tab-a" }));
    expect(service.list({ tabId: "tab-a", limit: 10, offset: 0 }).ok && store.rows.filter((r) => r.tabId === "tab-a")).toHaveLength(2);
    expect(service.removeTab("tab-a")).toBe(2);
    expect(store.rows.map((r) => r.tabId)).toEqual(["tab-b"]);
  });
  it("refuses a tab ID that is not a plain identifier", () => {
    const { service } = setup();
    expect(service.record(entry({ tabId: "a b; drop" })).ok).toBe(false);
  });
  it("accepts a null row count for failed or cancelled runs", () => {
    const { service } = setup();
    expect(service.record(entry({ rowCount: null })).ok).toBe(true);
  });
  it.each([
    ["empty environment", { environmentId: " " }],
    ["empty sql", { sql: "  " }],
    ["huge sql", { sql: "x".repeat(MAX_HISTORY_SQL_CHARS + 1) }],
    ["negative rows", { rowCount: -1 }],
    ["fractional rows", { rowCount: 1.5 }],
    ["NaN duration", { durationMs: Number.NaN }],
    ["negative duration", { durationMs: -5 }],
  ])("rejects %s and stores nothing", (_name, over) => {
    const { store, service } = setup();
    const r = service.record(entry(over));
    expect(r.ok).toBe(false);
    expect(store.rows).toHaveLength(0);
  });
});

describe("the off switch", () => {
  it("records nothing while off and keeps what was already stored", () => {
    const { store, service } = setup();
    service.record(entry());
    expect(service.updateSettings({ ...DEFAULT_HISTORY_SETTINGS, enabled: false }).ok).toBe(true);
    expect(service.record(entry())).toEqual({ ok: true, value: null });
    expect(store.rows).toHaveLength(1);
  });
  it("starts disabled when told to", () => {
    const { store, service } = setup({ ...DEFAULT_HISTORY_SETTINGS, enabled: false });
    service.record(entry());
    expect(store.rows).toHaveLength(0);
  });
});

describe("retention", () => {
  it("keeps only the newest entries up to the limit", () => {
    const { store, service, time } = setup({ enabled: true, maxEntries: 3, retentionDays: null });
    for (let i = 1; i <= 5; i++) {
      time.now += 1000;
      service.record(entry({ sql: `select ${String(i)} from dual` }));
    }
    expect(store.rows.map((r) => r.sql).sort()).toEqual(["select 3 from dual", "select 4 from dual", "select 5 from dual"]);
  });
  it("removes entries older than the retention period", () => {
    const { store, service, time } = setup({ enabled: true, maxEntries: 100, retentionDays: 30 });
    service.record(entry({ sql: "select 'old' from dual" }));
    time.now += 31 * DAY;
    service.record(entry({ sql: "select 'new' from dual" }));
    expect(store.rows.map((r) => r.sql)).toEqual(["select 'new' from dual"]);
  });
  it("keeps an entry exactly at the boundary", () => {
    const { store, service, time } = setup({ enabled: true, maxEntries: 100, retentionDays: 30 });
    service.record(entry());
    time.now += 30 * DAY;
    service.record(entry());
    expect(store.rows).toHaveLength(2);
  });
  it("prunes immediately when settings tighten", () => {
    const { store, service, time } = setup();
    for (let i = 0; i < 5; i++) {
      time.now += 1000;
      service.record(entry());
    }
    service.updateSettings({ enabled: true, maxEntries: 2, retentionDays: null });
    expect(store.rows).toHaveLength(2);
  });
});

describe("settings validation", () => {
  it.each([
    { enabled: true, maxEntries: 0, retentionDays: null },
    { enabled: true, maxEntries: 1.5, retentionDays: null },
    { enabled: true, maxEntries: 100_001, retentionDays: null },
    { enabled: true, maxEntries: 10, retentionDays: 0 },
    { enabled: true, maxEntries: 10, retentionDays: 3651 },
    { enabled: true, maxEntries: 10, retentionDays: Number.NaN },
    { enabled: "yes" as unknown as boolean, maxEntries: 10, retentionDays: null },
  ])("rejects %j", (s) => {
    expect(validateSettings(s).ok).toBe(false);
  });
  it("keeps the old settings when an update is rejected", () => {
    const { service } = setup();
    expect(service.updateSettings({ enabled: true, maxEntries: 0, retentionDays: null }).ok).toBe(false);
    expect(service.getSettings()).toEqual(DEFAULT_HISTORY_SETTINGS);
  });
  it("falls back to defaults when the stored settings are invalid", () => {
    const { service } = setup({ enabled: true, maxEntries: -4, retentionDays: null });
    expect(service.getSettings()).toEqual(DEFAULT_HISTORY_SETTINGS);
  });
});

describe("list, remove and clear", () => {
  it("lists newest first and filters by environment and text", () => {
    const { service, time } = setup();
    for (const [env, sql] of [["a", "select Alpha from t"], ["b", "select beta from t"], ["a", "select gamma from t"]] as const) {
      time.now += 1000;
      service.record(entry({ environmentId: env, sql }));
    }
    const all = service.list({ limit: 10, offset: 0 });
    expect(all.ok && all.value.map((e) => e.sql)).toEqual(["select gamma from t", "select beta from t", "select Alpha from t"]);
    const onlyA = service.list({ environmentId: "a", limit: 10, offset: 0 });
    expect(onlyA.ok && onlyA.value).toHaveLength(2);
    const text = service.list({ text: "ALPHA", limit: 10, offset: 0 });
    expect(text.ok && text.value.map((e) => e.sql)).toEqual(["select Alpha from t"]);
  });
  it("pages results and rejects bad paging", () => {
    const { service, time } = setup();
    for (let i = 0; i < 3; i++) {
      time.now += 1000;
      service.record(entry());
    }
    const page = service.list({ limit: 2, offset: 2 });
    expect(page.ok && page.value).toHaveLength(1);
    expect(service.list({ limit: 0, offset: 0 }).ok).toBe(false);
    expect(service.list({ limit: 501, offset: 0 }).ok).toBe(false);
    expect(service.list({ limit: 5, offset: -1 }).ok).toBe(false);
  });
  it("removes one entry and clears all, even while history is off", () => {
    const { store, service } = setup();
    service.record(entry());
    service.record(entry());
    expect(service.remove(1)).toBe(true);
    expect(service.remove(99)).toBe(false);
    service.updateSettings({ ...DEFAULT_HISTORY_SETTINGS, enabled: false });
    service.clear();
    expect(store.rows).toHaveLength(0);
  });
});
