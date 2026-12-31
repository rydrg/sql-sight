import { describe, expect, it } from "vitest";
import { DEFAULT_APPLICATIONS } from "../../src/core/metadata/names";
import { createMetadataStore, MAX_CACHED_COLUMN_TABLES } from "../../src/shell/metadataStore";
import { MemoryFs } from "../helpers/memoryFs";

const DIR = "C:\\data";
const WHEN = "2026-12-15T10:00:00.000Z";

describe("metadata store", () => {
  it("returns nothing before anything is loaded", async () => {
    const store = createMetadataStore(new MemoryFs(), DIR);
    expect(await store.loadApplications("env-1")).toEqual([]);
    expect(await store.loadColumns("env-1", "PER_X")).toBeNull();
  });

  it("saves one application at a time and keeps the others", async () => {
    const store = createMetadataStore(new MemoryFs(), DIR);
    expect(await store.saveApplication("env-1", { id: "hcm", loadedAt: WHEN, tables: ["B_T", "A_T"] })).toBe(true);
    expect(await store.saveApplication("env-1", { id: "scm", loadedAt: "2026-12-16T10:00:00.000Z", tables: ["INV_X"] })).toBe(true);
    const loaded = await store.loadApplications("env-1");
    expect(loaded.map((a) => a.id).sort()).toEqual(["hcm", "scm"]);
    expect(loaded.find((a) => a.id === "hcm")).toEqual({ id: "hcm", loadedAt: WHEN, tables: ["A_T", "B_T"], views: [] });
  });

  it("replaces an application's names when it is loaded again", async () => {
    const store = createMetadataStore(new MemoryFs(), DIR);
    await store.saveApplication("env-1", { id: "hcm", loadedAt: WHEN, tables: ["OLD_T"] });
    await store.saveApplication("env-1", { id: "hcm", loadedAt: "2026-12-20T10:00:00.000Z", tables: ["NEW_T"] });
    const loaded = await store.loadApplications("env-1");
    expect(loaded).toEqual([{ id: "hcm", loadedAt: "2026-12-20T10:00:00.000Z", tables: ["NEW_T"], views: [] }]);
  });

  it("keeps each environment's names apart", async () => {
    const store = createMetadataStore(new MemoryFs(), DIR);
    await store.saveApplication("env-1", { id: "hcm", loadedAt: WHEN, tables: ["A_T"] });
    expect(await store.loadApplications("env-2")).toEqual([]);
  });

  it("filters odd names when loading, so an edited file cannot feed text into suggestions", async () => {
    const fs = new MemoryFs();
    fs.files.set(`${DIR}\\metadata\\env-1.tables.json`, JSON.stringify({ schemaVersion: 2, applications: [{ id: "hcm", loadedAt: WHEN, tables: ["OK_T", "<script>", "lower", "DR$X"] }] }));
    expect((await createMetadataStore(fs, DIR).loadApplications("env-1"))[0]?.tables).toEqual(["OK_T"]);
  });

  it("treats a damaged, old or invalid cache as empty", async () => {
    const bad = [
      "{ nope",
      JSON.stringify({ schemaVersion: 1, loadedAt: WHEN, tables: ["A_T"] }),
      JSON.stringify({ schemaVersion: 2, applications: [{ id: "hcm", loadedAt: "yesterday", tables: [] }] }),
      JSON.stringify({ schemaVersion: 2, applications: [{ id: "other", loadedAt: WHEN, tables: [] }] }),
      JSON.stringify({ schemaVersion: 2, applications: [{ id: "hcm", loadedAt: WHEN, tables: [] }, { id: "hcm", loadedAt: WHEN, tables: [] }] }),
      JSON.stringify({ schemaVersion: 2, applications: [{ id: "hcm", loadedAt: WHEN, tables: "x" }] }),
      JSON.stringify({ schemaVersion: 2, applications: "x" }),
    ];
    for (const text of bad) {
      const fs = new MemoryFs();
      fs.files.set(`${DIR}\\metadata\\env-1.tables.json`, text);
      expect(await createMetadataStore(fs, DIR).loadApplications("env-1")).toEqual([]);
    }
  });

  it("refuses an environment id that is not a plain id, so it cannot point at another file", async () => {
    const store = createMetadataStore(new MemoryFs(), DIR);
    expect(await store.saveApplication("..\\..\\evil", { id: "hcm", loadedAt: WHEN, tables: ["A_T"] })).toBe(false);
    expect(await store.loadApplications("..\\evil")).toEqual([]);
    expect(await store.saveColumns("a/b", "T", ["C"])).toBe(false);
  });

  it("keeps columns per table, replacing a table's list when it is saved again", async () => {
    const store = createMetadataStore(new MemoryFs(), DIR);
    await store.saveColumns("env-1", "PER_X", ["ID", "NAME"]);
    await store.saveColumns("env-1", "PER_Y", ["A"]);
    await store.saveColumns("env-1", "PER_X", ["ID", "NAME", "DOB"]);
    expect(await store.loadColumns("env-1", "PER_X")).toEqual(["ID", "NAME", "DOB"]);
    expect(await store.loadColumns("env-1", "PER_Y")).toEqual(["A"]);
    expect(await store.loadColumns("env-1", "PER_Z")).toBeNull();
  });

  it("can store columns for a table named like a forbidden key", async () => {
    const store = createMetadataStore(new MemoryFs(), DIR);
    expect(await store.saveColumns("env-1", "TOKEN", ["ID"])).toBe(true);
    expect(await store.loadColumns("env-1", "TOKEN")).toEqual(["ID"]);
  });

  it("drops the oldest tables' columns past the limit", async () => {
    const store = createMetadataStore(new MemoryFs(), DIR);
    await store.saveColumnsMany("env-1", Array.from({ length: MAX_CACHED_COLUMN_TABLES + 3 }, (_, i) => ({ table: `T${String(i)}`, columns: ["C"] })));
    expect(await store.columnTableCount("env-1")).toBe(MAX_CACHED_COLUMN_TABLES);
    expect(await store.loadColumns("env-1", "T0")).toBeNull();
    expect(await store.loadColumns("env-1", `T${String(MAX_CACHED_COLUMN_TABLES + 2)}`)).toEqual(["C"]);
  });

  it("saves many tables in one write, replaces repeats, and counts them", async () => {
    const store = createMetadataStore(new MemoryFs(), DIR);
    await store.saveColumns("env-1", "A_T", ["OLD"]);
    expect(await store.saveColumnsMany("env-1", [{ table: "A_T", columns: ["ID", "NAME", "bad name"] }, { table: "B_T", columns: ["X"] }])).toBe(true);
    expect(await store.loadColumns("env-1", "A_T")).toEqual(["ID", "NAME"]);
    expect(await store.columnTableCount("env-1")).toBe(2);
    expect(await store.columnTableCount("env-2")).toBe(0);
    expect(await store.saveColumnsMany("../evil", [{ table: "A", columns: ["B"] }])).toBe(false);
  });

  it("keeps working after a clear (the in-memory copy is dropped too)", async () => {
    const store = createMetadataStore(new MemoryFs(), DIR);
    await store.saveColumnsMany("env-1", [{ table: "A_T", columns: ["ID"] }]);
    await store.clear("env-1");
    expect(await store.columnTableCount("env-1")).toBe(0);
    expect(await store.loadColumns("env-1", "A_T")).toBeNull();
  });

  it("clears one environment's cache only", async () => {
    const store = createMetadataStore(new MemoryFs(), DIR);
    for (const id of ["env-1", "env-2"]) {
      await store.saveApplication(id, { id: "hcm", loadedAt: WHEN, tables: ["A_T"] });
      await store.saveColumns(id, "A_T", ["C"]);
    }
    await store.clear("env-1");
    expect(await store.loadApplications("env-1")).toEqual([]);
    expect(await store.loadColumns("env-1", "A_T")).toBeNull();
    expect(await store.loadApplications("env-2")).toHaveLength(1);
  });

  it("gives the default applications until settings are saved, then keeps what was saved", async () => {
    const fs = new MemoryFs();
    const store = createMetadataStore(fs, DIR);
    expect((await store.loadSettings()).applications).toEqual(DEFAULT_APPLICATIONS);
    const changed = DEFAULT_APPLICATIONS.map((a, i) => (i === 0 ? { ...a, prefixes: ["XX_"] } : a));
    expect(await store.saveSettings({ applications: changed })).toBe(true);
    expect((await createMetadataStore(fs, DIR).loadSettings()).applications).toEqual(changed);
    const emptied = DEFAULT_APPLICATIONS.map((a) => ({ ...a, prefixes: [] }));
    expect(await store.saveSettings({ applications: emptied })).toBe(true);
    expect((await createMetadataStore(fs, DIR).loadSettings()).applications).toEqual(emptied);
  });

  it("falls back to the defaults for a damaged or old settings file", async () => {
    for (const text of [JSON.stringify({ schemaVersion: 2, applications: [] }), JSON.stringify({ schemaVersion: 1, focusPrefixes: ["PER_"] }), "{ nope"]) {
      const fs = new MemoryFs();
      fs.files.set(`${DIR}\\metadata-settings.json`, text);
      expect((await createMetadataStore(fs, DIR).loadSettings()).applications).toEqual(DEFAULT_APPLICATIONS);
    }
  });
});

describe("view names in the cache", () => {
  it("keeps the views that are among the names and drops the rest", async () => {
    const fs = new MemoryFs();
    const store = createMetadataStore(fs, DIR);
    await store.saveApplication("env-1", { id: "hcm", loadedAt: "2026-12-15T10:00:00.000Z", tables: ["A_T", "B_V"], views: ["B_V", "NOT_LISTED"] });
    const loaded = await store.loadApplications("env-1");
    expect(loaded[0]?.views).toEqual(["B_V"]);
  });
});
