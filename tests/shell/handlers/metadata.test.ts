import { describe, expect, it, vi } from "vitest";
import type { HttpRequest, HttpResponse } from "../../../src/core/bip/client";
import { DEFAULT_APPLICATIONS } from "../../../src/core/metadata/names";
import { decodeBase64Utf8 } from "../../../src/core/util/base64";
import { envelope, setup } from "../../helpers/handlers";

describe("metadata cache", () => {
  const rowset = (names: string[]): string => `<ROWSET>${names.map((n) => `<ROW><C>${n}</C></ROW>`).join("")}</ROWSET>`;
  const sqlOf = (body: string | null): string => decodeBase64Utf8(/<pub:item>([A-Za-z0-9+/=]{20,})<\/pub:item>/.exec(body ?? "")?.[1] ?? "") ?? "";
  /** Answers each prefix query with names for that prefix, plus noise the app must drop. */
  const byPrefix = (r: HttpRequest): Promise<HttpResponse> => {
    const pattern = /LIKE '([A-Z0-9_$#\\%]+)'/.exec(sqlOf(r.body))?.[1] ?? "";
    const names: Record<string, string[]> = {
      "PER\\_%": ["PER_B", "PER_A", "per_lower", "DR$X", "PERX_NOT_MINE"],
      "PAY\\_%": ["PAY_X"],
    };
    return Promise.resolve({ status: 200, body: envelope(rowset(names[pattern] ?? [])) });
  };
  const hcm = (requestId: string) => ({ requestId, environmentId: "env-dev", applicationId: "hcm" as const });

  it("loads one application, one query per prefix, keeps only usable names with that prefix, and saves them", async () => {
    const s = setup({ respond: byPrefix });
    await s.handlers.saveMetadataSettings({ settings: { applications: DEFAULT_APPLICATIONS.map((a) => (a.id === "hcm" ? { ...a, prefixes: ["PER_", "PAY_"] } : a)) } });
    const r = await s.handlers.refreshMetadata(hcm("rf1"));
    expect(r.ok && r.value).toMatchObject({ tableCount: 3, incomplete: false, loadedAt: "2026-12-15T10:00:00.000Z" });
    // Two prefix queries and one columns query.
    expect(s.requests).toHaveLength(3);
    const got = await s.handlers.getMetadata({ environmentId: "env-dev" });
    expect(got).toEqual({
      ok: true,
      value: {
        applications: [
          { id: "hcm", loadedAt: "2026-12-15T10:00:00.000Z", count: 3 },
          { id: "financials", loadedAt: null, count: 0 },
          { id: "scm", loadedAt: null, count: 0 },
          { id: "common", loadedAt: null, count: 0 },
        ],
        tables: ["PAY_X", "PER_A", "PER_B"],
        views: [],
        columnTables: 0,
      },
    });
  });

  describe("columns of common objects", () => {
    const pairs = (rows: [string, string][]): string => `<ROWSET>${rows.map(([t, c]) => `<ROW><T>${t}</T><C>${c}</C></ROW>`).join("")}</ROWSET>`;
    /** Names include two common objects and one that is not; the columns query answers for the two common ones only. */
    const withColumns = (r: HttpRequest): Promise<HttpResponse> => {
      const sql = sqlOf(r.body);
      if (sql.includes("all_tab_columns")) {
        return Promise.resolve({ status: 200, body: envelope(pairs([["PER_ALL_PEOPLE_F", "PERSON_ID"], ["PER_ALL_PEOPLE_F", "EFFECTIVE_START_DATE"], ["PER_PERSON_NAMES_F", "LAST_NAME"]])) });
      }
      return Promise.resolve({ status: 200, body: envelope(rowset(["PER_ALL_PEOPLE_F", "PER_PERSON_NAMES_F", "PER_OBSCURE_THING"])) });
    };
    const single = (s: ReturnType<typeof setup>) => s.handlers.saveMetadataSettings({ settings: { applications: DEFAULT_APPLICATIONS.map((a) => (a.id === "hcm" ? { ...a, prefixes: ["PER_"] } : a)) } });

    it("loads and saves the columns of the common objects the tenant has, in one query, and reports progress", async () => {
      const progress: { phase: string; done: number; total: number }[] = [];
      const s = setup({ respond: withColumns, progress: (p) => progress.push({ phase: p.phase, done: p.done, total: p.total }) });
      await single(s);
      const r = await s.handlers.refreshMetadata(hcm("rf1"));
      expect(r.ok && r.value.columnTables).toBe(2);
      expect(s.requests).toHaveLength(2);
      const sql = sqlOf(s.requests[1]?.body ?? "");
      // Every loaded name is asked for, the common ones first.
      expect(sql).toContain("table_name IN ('PER_ALL_PEOPLE_F', 'PER_PERSON_NAMES_F', 'PER_OBSCURE_THING')");
      expect(progress).toEqual([{ phase: "names", done: 0, total: 1 }, { phase: "columns", done: 0, total: 3 }]);
      const got = await s.handlers.getMetadata({ environmentId: "env-dev" });
      expect(got.ok && got.value.columnTables).toBe(2);
      const cols = await s.handlers.getColumns({ requestId: "c1", environmentId: "env-dev", table: "PER_ALL_PEOPLE_F" });
      expect(cols.ok && cols.value.names).toEqual(["PERSON_ID", "EFFECTIVE_START_DATE"]);
      expect(s.requests).toHaveLength(2);
    });

    it("asks for the columns in batches of 100", async () => {
      const many = Array.from({ length: 250 }, (_, i) => `PER_T${String(i).padStart(3, "0")}`);
      const s = setup({ respond: (r) => Promise.resolve({ status: 200, body: envelope(sqlOf(r.body).includes("all_tab_columns") ? pairs([]) : rowset(many)) }) });
      await single(s);
      await s.handlers.refreshMetadata(hcm("rf1"));
      expect(s.requests).toHaveLength(1 + 3);
    });

    it("keeps the saved names when the columns query fails", async () => {
      const s = setup({ respond: (r) => (sqlOf(r.body).includes("all_tab_columns") ? Promise.resolve({ status: 500, body: "" }) : withColumns(r)) });
      await single(s);
      const r = await s.handlers.refreshMetadata(hcm("rf1"));
      expect(r.ok && r.value).toMatchObject({ tableCount: 3, columnTables: 0 });
      const got = await s.handlers.getMetadata({ environmentId: "env-dev" });
      expect(got.ok && got.value.tables).toContain("PER_ALL_PEOPLE_F");
    });
  });

  it("asks only for upper-case tables and views, with the prefix escaped", async () => {
    const s = setup({ respond: byPrefix });
    await s.handlers.refreshMetadata(hcm("rf1"));
    const sql = sqlOf(s.requests[0]?.body ?? "");
    expect(sql).toContain("SELECT DISTINCT object_name, object_type FROM all_objects");
    expect(sql).toContain("object_type IN ('TABLE', 'VIEW')");
    expect(sql).toContain("object_name = UPPER(object_name)");
    expect(sql).toContain("LIKE 'PER\\_%' ESCAPE '\\'");
  });

  it("loads only the chosen application and leaves the others as they were", async () => {
    const s = setup({ respond: byPrefix });
    await s.handlers.refreshMetadata(hcm("rf1"));
    await s.handlers.refreshMetadata({ requestId: "rf2", environmentId: "env-dev", applicationId: "financials" });
    const got = await s.handlers.getMetadata({ environmentId: "env-dev" });
    expect(got.ok && got.value.applications.map((a) => a.loadedAt !== null)).toEqual([true, true, false, false]);
  });

  it("records an application that has nothing as loaded with zero names", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 200, body: envelope(rowset([])) }) });
    const r = await s.handlers.refreshMetadata(hcm("rf1"));
    expect(r.ok && r.value.tableCount).toBe(0);
    const got = await s.handlers.getMetadata({ environmentId: "env-dev" });
    expect(got.ok && got.value.applications[0]).toEqual({ id: "hcm", loadedAt: "2026-12-15T10:00:00.000Z", count: 0 });
  });

  it("refuses an application with no prefixes", async () => {
    const s = setup({ respond: byPrefix });
    await s.handlers.saveMetadataSettings({ settings: { applications: DEFAULT_APPLICATIONS.map((a) => (a.id === "hcm" ? { ...a, prefixes: [] } : a)) } });
    const r = await s.handlers.refreshMetadata(hcm("rf1"));
    expect(!r.ok && r.error.kind).toBe("no_prefixes");
    expect(s.requests).toHaveLength(0);
  });

  it("stops at the first failing prefix and saves nothing", async () => {
    let calls = 0;
    const s = setup({ respond: (r) => { calls += 1; return calls === 2 ? Promise.resolve({ status: 500, body: "boom" }) : byPrefix(r); } });
    const r = await s.handlers.refreshMetadata(hcm("rf1"));
    expect(r.ok).toBe(false);
    expect(calls).toBe(2);
    const got = await s.handlers.getMetadata({ environmentId: "env-dev" });
    expect(got.ok && got.value.applications.every((a) => a.loadedAt === null)).toBe(true);
  });

  it("can be stopped between prefixes", async () => {
    let calls = 0;
    const holder: { s?: ReturnType<typeof setup> } = {};
    const s = setup({ respond: (r) => { calls += 1; if (calls === 2) void holder.s?.handlers.cancelQuery({ requestId: "rf1" }); return byPrefix(r); } });
    holder.s = s;
    const r = await s.handlers.refreshMetadata(hcm("rf1"));
    expect(!r.ok && r.error.kind).toBe("cancelled");
    expect(calls).toBeLessThan(DEFAULT_APPLICATIONS[0]?.prefixes.length ?? 0);
  });

  it("refuses a second refresh for the same environment while one is running", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const s = setup({ respond: async (r) => { await gate; return byPrefix(r); } });
    const first = s.handlers.refreshMetadata(hcm("rf1"));
    const second = await s.handlers.refreshMetadata({ requestId: "rf2", environmentId: "env-dev", applicationId: "scm" });
    expect(!second.ok && second.error.kind).toBe("busy");
    release();
    expect((await first).ok).toBe(true);
  });

  it("refuses an unknown environment", async () => {
    const s = setup();
    expect((await s.handlers.refreshMetadata({ requestId: "rf1", environmentId: "nope", applicationId: "hcm" })).ok).toBe(false);
  });

  it("fetches a table's columns once, then answers from the cache", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 200, body: envelope(rowset(["PERSON_ID", "ATTRIBUTE1", "odd name"])) }) });
    const first = await s.handlers.getColumns({ requestId: "c1", environmentId: "env-dev", table: "zz_test_table" });
    expect(first).toEqual({ ok: true, value: { names: ["PERSON_ID", "ATTRIBUTE1"] } });
    expect(sqlOf(s.requests[0]?.body ?? "")).toContain("table_name = 'ZZ_TEST_TABLE'");
    const second = await s.handlers.getColumns({ requestId: "c2", environmentId: "env-dev", table: "ZZ_TEST_TABLE" });
    expect(second).toEqual(first);
    expect(s.requests).toHaveLength(1);
  });

  it("answers a common table from the columns that ship with the app, without asking the tenant", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 500, body: "" }) });
    const r = await s.handlers.getColumns({ requestId: "c1", environmentId: "env-dev", table: "per_all_people_f" });
    expect(r.ok && r.value.names).toContain("PERSON_ID");
    expect(s.requests).toHaveLength(0);
  });

  it("does not remember an unknown table", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 200, body: envelope(rowset([])) }) });
    await s.handlers.getColumns({ requestId: "c1", environmentId: "env-dev", table: "NOPE_T" });
    await s.handlers.getColumns({ requestId: "c2", environmentId: "env-dev", table: "NOPE_T" });
    expect(s.requests).toHaveLength(2);
  });

  it("saves and returns the prefix settings", async () => {
    const s = setup();
    const first = await s.handlers.getMetadataSettings({});
    expect(first.ok && first.value.applications).toEqual(DEFAULT_APPLICATIONS);
    const changed = DEFAULT_APPLICATIONS.map((a) => (a.id === "common" ? { ...a, prefixes: ["FND_"] } : a));
    expect(await s.handlers.saveMetadataSettings({ settings: { applications: changed } })).toEqual({ ok: true, value: { applications: changed } });
    expect(await s.handlers.getMetadataSettings({})).toEqual({ ok: true, value: { applications: changed } });
  });
});

describe("column details and clearing the saved names", () => {
  const row = (cells: readonly (string | number)[]): string => `<ROW>${cells.map((c, i) => `<C${String(i)}>${String(c)}</C${String(i)}>`).join("")}</ROW>`;
  const answer = (rows: string): Promise<HttpResponse> => Promise.resolve({ status: 200, body: envelope(`<ROWSET>${rows}</ROWSET>`) });
  const sqlText = (body: string | null): string => decodeBase64Utf8(/<pub:item>([A-Za-z0-9+/=]{20,})<\/pub:item>/.exec(body ?? "")?.[1] ?? "") ?? "";

  it("returns each column's type and key, and the kind of object", async () => {
    const s = setup({
      respond: (r) => {
        const sql = sqlText(r.body);
        if (sql.includes("object_type")) return answer(row(["VIEW"]));
        if (sql.includes("all_constraints")) return answer(row(["PERSON_ID"]));
        return answer(row(["PERSON_ID", "NUMBER", 22, 18, 0]) + row(["NAME", "VARCHAR2", 30, "", ""]) + row(["odd name", "DATE", 7, "", ""]) + row(["CREATED", "DATE", 7, "", ""]));
      },
    });
    const r = await s.handlers.getColumnDetails({ requestId: "d1", environmentId: "env-dev", table: "per_all_people_f" });
    expect(r).toEqual({
      ok: true,
      value: {
        kind: "VIEW",
        columns: [
          { name: "PERSON_ID", dataType: "NUMBER(18)", key: true },
          { name: "NAME", dataType: "VARCHAR2(30)", key: false },
          { name: "CREATED", dataType: "DATE", key: false },
        ],
      },
    });
    expect(sqlText(s.requests[0]?.body ?? "")).toContain("table_name = 'PER_ALL_PEOPLE_F'");
  });

  it("still returns the columns when the kind and key cannot be read", async () => {
    let calls = 0;
    const s = setup({ respond: () => { calls += 1; return calls === 1 ? answer(row(["A", "DATE", 7, "", ""])) : Promise.resolve({ status: 500, body: "no" }); } });
    const r = await s.handlers.getColumnDetails({ requestId: "d1", environmentId: "env-dev", table: "T" });
    expect(r).toEqual({ ok: true, value: { kind: null, columns: [{ name: "A", dataType: "DATE", key: false }] } });
  });

  it("stops all its queries with one Stop", async () => {
    let calls = 0;
    const s = setup({ respond: (r) => { calls += 1; return calls === 1 ? answer(row(["A", "DATE", 7, "", ""])) : new Promise((_resolve, reject) => { r.signal.addEventListener("abort", () => { reject(new Error("aborted")); }); }); } });
    const asked = s.handlers.getColumnDetails({ requestId: "d1", environmentId: "env-dev", table: "T" });
    await vi.waitFor(() => { expect(calls).toBe(2); });
    await s.handlers.cancelQuery({ requestId: "d1" });
    expect(await asked).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    expect(calls).toBe(2);
  });

  it("fails when the columns cannot be read, and refuses an unknown environment", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 500, body: "no" }) });
    expect((await s.handlers.getColumnDetails({ requestId: "d1", environmentId: "env-dev", table: "T" })).ok).toBe(false);
    expect((await s.handlers.getColumnDetails({ requestId: "d2", environmentId: "nope", table: "T" })).ok).toBe(false);
    expect((await s.handlers.clearMetadata({ environmentId: "nope" })).ok).toBe(false);
  });

  it("records which names are views, and forgets everything when cleared", async () => {
    const s = setup({
      respond: (r) => (/LIKE 'PER/.test(sqlText(r.body)) ? answer(row(["PER_A", "TABLE"]) + row(["PER_V", "VIEW"]) + row(["PER_STRAY", "VIEW"])) : answer("")),
    });
    await s.handlers.saveMetadataSettings({ settings: { applications: DEFAULT_APPLICATIONS.map((a) => (a.id === "hcm" ? { ...a, prefixes: ["PER_"] } : a)) } });
    await s.handlers.refreshMetadata({ requestId: "rf1", environmentId: "env-dev", applicationId: "hcm" });
    const got = await s.handlers.getMetadata({ environmentId: "env-dev" });
    expect(got.ok && got.value.views).toEqual(["PER_STRAY", "PER_V"]);
    expect(await s.handlers.clearMetadata({ environmentId: "env-dev" })).toEqual({ ok: true, value: null });
    const after = await s.handlers.getMetadata({ environmentId: "env-dev" });
    expect(after.ok && after.value.tables).toEqual([]);
  });
});
