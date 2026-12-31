import { describe, expect, it } from "vitest";
import { createAutosaveStore } from "../../src/shell/autosaveStore";
import { MemoryFs } from "../helpers/memoryFs";

const OLD = "C:\\data\\autosave";
const source = { path: "C:\\q\\a.sql", file: { mtimeMs: 1234.5, size: 10 } };

describe("autosave store", () => {
  it("keeps copies in the data folder by default and in the chosen folder when one is set", async () => {
    const fs = new MemoryFs();
    let chosen: string | null = null;
    const store = createAutosaveStore(fs, "C:\\data", () => chosen);
    expect(store.root()).toBe(OLD);
    await store.write("untitled", "t1", "select 1");
    expect(await fs.readText(`${OLD}\\untitled\\t1.sql`)).toBe("select 1");
    chosen = "D:\\Unsaved";
    expect(store.root()).toBe("D:\\Unsaved");
    await store.write("edit", "t2", "select 2");
    expect(await fs.readText("D:\\Unsaved\\edits\\t2.sql")).toBe("select 2");
  });
});

describe("the file that edits belong to", () => {
  it("is kept beside the copy, without any text, and goes with it", async () => {
    const fs = new MemoryFs();
    const store = createAutosaveStore(fs, "C:\\data");
    await store.write("edit", "t1", "select secret", source);
    expect(await store.source("t1")).toEqual(source);
    expect(await fs.readText(`${OLD}\\edits\\t1.base.json`)).not.toContain("secret");
    await store.clear("t1");
    expect(fs.files.size).toBe(0);
    expect(await store.source("t1")).toBeNull();
  });
  it("is written again only when it changes", async () => {
    const fs = new MemoryFs();
    const store = createAutosaveStore(fs, "C:\\data");
    const writes = (): number => fs.log.filter((l) => l.startsWith("write") && l.includes("base.json")).length;
    await store.write("edit", "t1", "a", source);
    await store.write("edit", "t1", "ab", source);
    expect(writes()).toBe(1);
    await store.write("edit", "t1", "abc", { ...source, file: null });
    expect(writes()).toBe(2);
    expect(await store.source("t1")).toEqual({ path: source.path, file: null });
  });
  it("fails the write when it cannot be kept", async () => {
    const fs = new MemoryFs();
    fs.failNext("writeTextSynced", "base.json", 1);
    await expect(createAutosaveStore(fs, "C:\\data").write("edit", "t1", "a", source)).rejects.toThrow();
  });
  it.each([
    ["damaged JSON", "{"],
    ["a relative path", JSON.stringify({ schemaVersion: 1, path: "..\\a.sql", file: null })],
    ["a network path", JSON.stringify({ schemaVersion: 1, path: "\\\\server\\share\\a.sql", file: null })],
    ["a date that is not a number", JSON.stringify({ schemaVersion: 1, path: "C:\\q\\a.sql", file: { mtimeMs: "x", size: 1 } })],
    ["no file entry", JSON.stringify({ schemaVersion: 1, path: "C:\\q\\a.sql" })],
  ])("is ignored with %s", async (_name, text) => {
    const fs = new MemoryFs();
    await fs.writeTextSynced(`${OLD}\\edits\\t1.base.json`, text);
    expect(await createAutosaveStore(fs, "C:\\data").source("t1")).toBeNull();
  });
});

describe("list", () => {
  it("names every copy and ignores files that are not its own", async () => {
    const fs = new MemoryFs();
    const store = createAutosaveStore(fs, "C:\\data");
    expect(await store.list()).toEqual([]);
    await store.write("untitled", "t1", "1");
    await store.write("edit", "t2", "2", source);
    await store.write("edit", "t3", "3");
    for (const name of ["notes.txt", "bad name.sql", "t9.sql.tmp"]) await fs.writeTextSynced(`${OLD}\\untitled\\${name}`, "x");
    expect(await store.list()).toEqual([
      { docId: "t2", kind: "edit", path: source.path },
      { docId: "t3", kind: "edit", path: null },
      { docId: "t1", kind: "untitled", path: null },
    ]);
  });
});

