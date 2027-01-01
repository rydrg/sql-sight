import { describe, expect, it } from "vitest";
import { setup } from "../../helpers/handlers";

describe("history channels", () => {
  it("keeps each tab's queries apart and removes a tab's entries when asked", async () => {
    const s = setup({});
    const runIn = (tabId: string, sql: string) => s.handlers.runQuery({ requestId: `r${Math.random().toString(36).slice(2, 10)}`, environmentId: "env-dev", tabId, sql, binds: {} });
    await runIn("tab-a", "select 1 from dual");
    await runIn("tab-b", "select 2 from dual");
    await runIn("tab-a", "select 3 from dual");
    const a = await s.handlers.getHistory({ limit: 10, offset: 0, tabId: "tab-a" });
    expect(a.ok && a.value.entries.map((e) => e.sql)).toEqual(["select 3 from dual", "select 1 from dual"]);
    expect(await s.handlers.deleteTabHistory({ tabId: "tab-a" })).toEqual({ ok: true, value: null });
    const rest = await s.handlers.getHistory({ limit: 10, offset: 0 });
    expect(rest.ok && rest.value.entries.map((e) => e.sql)).toEqual(["select 2 from dual"]);
  });

  const run = (s: ReturnType<typeof setup>, sql: string) => s.handlers.runQuery({ requestId: `r${Math.random().toString(36).slice(2, 10)}`, environmentId: "env-dev", tabId: "tab-1", sql, binds: {} });

  it("lists saved queries newest first, with a page size", async () => {
    const s = setup({});
    await run(s, "select 1 from dual");
    await run(s, "select 22 from dual");
    const all = await s.handlers.getHistory({ limit: 10, offset: 0 });
    expect(all.ok && all.value.entries.map((e) => e.sql)).toEqual(["select 22 from dual", "select 1 from dual"]);
    const one = await s.handlers.getHistory({ limit: 1, offset: 1 });
    expect(one.ok && one.value.entries.map((e) => e.sql)).toEqual(["select 1 from dual"]);
  });
  it("filters by text and environment", async () => {
    const s = setup({});
    await run(s, "select 1 from dual");
    await run(s, "select workers from dual");
    const hit = await s.handlers.getHistory({ text: "WORKERS", limit: 10, offset: 0 });
    expect(hit.ok && hit.value.entries).toHaveLength(1);
    const none = await s.handlers.getHistory({ environmentId: "other", limit: 10, offset: 0 });
    expect(none.ok && none.value.entries).toHaveLength(0);
  });
  it("sends only the stored fields: no rows, no password, no tenant", async () => {
    const s = setup({});
    await run(s, "select 1 from dual");
    const got = await s.handlers.getHistory({ limit: 10, offset: 0 });
    expect(got.ok && Object.keys(got.value.entries[0] ?? {}).sort()).toEqual(["durationMs", "environmentId", "executedAt", "id", "rowCount", "sql", "tabId"]);
  });
  it("deletes one entry and clears all", async () => {
    const s = setup({});
    await run(s, "select 1 from dual");
    await run(s, "select 2 from dual");
    const first = await s.handlers.getHistory({ limit: 10, offset: 0 });
    const id = first.ok ? first.value.entries[0]?.id ?? 0 : 0;
    await s.handlers.deleteHistoryEntry({ id });
    expect((await s.handlers.getHistory({ limit: 10, offset: 0 })).ok && s.store.rows.length).toBe(1);
    await s.handlers.clearHistory({});
    expect(s.store.rows).toHaveLength(0);
  });
  it("saves valid settings, persists them, and stops recording when switched off", async () => {
    const s = setup({});
    const r = await s.handlers.saveHistorySettings({ settings: { enabled: false, maxEntries: 50, retentionDays: null } });
    expect(r.ok).toBe(true);
    expect(s.savedSettings).toEqual([{ enabled: false, maxEntries: 50, retentionDays: null }]);
    await run(s, "select 1 from dual");
    expect(s.store.rows).toHaveLength(0);
    const got = await s.handlers.getHistorySettings({});
    expect(got.ok && got.value.enabled).toBe(false);
  });
  it("refuses invalid settings without saving them", async () => {
    const s = setup({});
    const r = await s.handlers.saveHistorySettings({ settings: { enabled: true, maxEntries: 0, retentionDays: 5 } });
    expect(r.ok).toBe(false);
    expect(s.savedSettings).toEqual([]);
  });
  it("reports a settings file that could not be written", async () => {
    const s = setup({ settingsSaveFails: true });
    const r = await s.handlers.saveHistorySettings({ settings: { enabled: true, maxEntries: 10, retentionDays: 5 } });
    expect(!r.ok && r.error.kind).toBe("io");
  });
  it("answers plainly when the database is broken", async () => {
    const s = setup({ historyBroken: true });
    s.store.list = () => { throw new Error("database is locked"); };
    const r = await s.handlers.getHistory({ limit: 10, offset: 0 });
    expect(!r.ok && r.error.kind).toBe("io");
    expect(JSON.stringify(r)).not.toContain("locked");
  });
});
