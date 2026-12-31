import { describe, expect, it } from "vitest";
import { createEnvironmentStore } from "../../src/shell/environmentStore";
import { MemoryFs } from "../helpers/memoryFs";

const FILE = "C:\\data\\environments.json";
const fields = {
  name: "Dev",
  type: "dev" as const,
  tenantUrl: "https://tenant.example.com",
  reportPath: "/Custom/Test/Report.xdo",
  username: "test.user",
  authMode: "password" as const,
};

function make() {
  const fs = new MemoryFs();
  let n = 0;
  const store = createEnvironmentStore(fs, "C:\\data", () => `env-${String((n += 1))}`);
  return { fs, store };
}

describe("environment store", () => {
  it("starts empty when there is no file", async () => {
    const { store } = make();
    expect(await store.load()).toEqual({ damaged: false });
    expect(store.list()).toEqual([]);
  });

  it("creates an environment with a new id and writes the file without any password", async () => {
    const { fs, store } = make();
    await store.load();
    const r = await store.save(fields);
    expect(r.ok && r.value.id).toBe("env-1");
    const text = fs.files.get(FILE) ?? "";
    expect(JSON.parse(text)).toEqual({ schemaVersion: 1, environments: [{ id: "env-1", ...fields }] });
    // The sign-in method is saved as a word, but no password value or field ever is.
    expect(text.toLowerCase().replace('"authmode": "password"', "")).not.toContain("password");
  });

  it("changes an existing environment and keeps its id", async () => {
    const { store } = make();
    await store.load();
    await store.save(fields);
    const r = await store.save({ ...fields, id: "env-1", name: "Dev renamed", reportPath: "/Custom/Other/Report.xdo" });
    expect(r.ok && r.value.name).toBe("Dev renamed");
    expect(store.list()).toHaveLength(1);
    expect(store.get("env-1")?.reportPath).toBe("/Custom/Other/Report.xdo");
  });

  it("keeps working after a reload from disk", async () => {
    const { fs, store } = make();
    await store.load();
    await store.save(fields);
    const again = createEnvironmentStore(fs, "C:\\data", () => "x");
    await again.load();
    expect(again.list().map((e) => e.name)).toEqual(["Dev"]);
  });

  it("refuses to change an environment that does not exist", async () => {
    const { store } = make();
    await store.load();
    const r = await store.save({ ...fields, id: "ghost" });
    expect(!r.ok && r.kind).toBe("not_found");
  });

  it("refuses a second environment with the same name, ignoring case", async () => {
    const { store } = make();
    await store.load();
    await store.save(fields);
    const r = await store.save({ ...fields, name: " DEV " });
    expect(!r.ok && r.kind).toBe("duplicate_name");
    expect(store.list()).toHaveLength(1);
  });

  it("allows saving an environment under its own name again", async () => {
    const { store } = make();
    await store.load();
    await store.save(fields);
    expect((await store.save({ ...fields, id: "env-1" })).ok).toBe(true);
  });

  it("rejects invalid settings without writing", async () => {
    const { fs, store } = make();
    await store.load();
    const r = await store.save({ ...fields, tenantUrl: "http://tenant.example.com" });
    expect(!r.ok && r.kind).toBe("invalid");
    expect(fs.files.has(FILE)).toBe(false);
  });

  it("removes an environment", async () => {
    const { store } = make();
    await store.load();
    await store.save(fields);
    expect((await store.remove("env-1")).ok).toBe(true);
    expect(store.list()).toEqual([]);
    const again = await store.remove("env-1");
    expect(!again.ok && again.kind).toBe("not_found");
  });

  it("keeps the old list when a write fails", async () => {
    const { fs, store } = make();
    await store.load();
    await store.save(fields);
    fs.failNext("rename", "environments.json", 3);
    const r = await store.save({ ...fields, id: "env-1", name: "Changed" });
    expect(!r.ok && r.kind).toBe("io");
    expect(store.get("env-1")?.name).toBe("Dev");
  });

  it("turns changes off when the file exists but cannot be read, and leaves the file alone", async () => {
    const { fs, store } = make();
    fs.files.set(FILE, "{ not json");
    expect(await store.load()).toEqual({ damaged: true });
    const r = await store.save(fields);
    expect(!r.ok && r.kind).toBe("environments_unreadable");
    const removed = await store.remove("env-1");
    expect(!removed.ok && removed.kind).toBe("environments_unreadable");
    expect(fs.files.get(FILE)).toBe("{ not json");
  });

  it("runs quick saves one after another without losing any", async () => {
    const { store } = make();
    await store.load();
    const all = await Promise.all([1, 2, 3, 4].map((i) => store.save({ ...fields, name: `Env ${String(i)}` })));
    expect(all.every((r) => r.ok)).toBe(true);
    expect(store.list().map((e) => e.name)).toEqual(["Env 1", "Env 2", "Env 3", "Env 4"]);
  });

  it("refuses more than the maximum number of environments", async () => {
    const { store } = make();
    await store.load();
    for (let i = 0; i < 50; i += 1) expect((await store.save({ ...fields, name: `E${String(i)}` })).ok).toBe(true);
    const r = await store.save({ ...fields, name: "one too many" });
    expect(!r.ok && r.kind).toBe("too_many");
  });
});
