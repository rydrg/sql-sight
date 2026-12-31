import { describe, expect, it } from "vitest";
import { noteFileUsed, pinFolder } from "../../src/core/workspace/workspace";
import { createAutosaveStore } from "../../src/shell/autosaveStore";
import { createWorkspaceStore } from "../../src/shell/workspaceStore";
import { MemoryFs } from "../helpers/memoryFs";

const FILE = "C:\\data\\settings.json";

describe("workspace store", () => {
  it("starts empty, then persists changes across a reload", async () => {
    const fs = new MemoryFs();
    const store = createWorkspaceStore(fs, "C:\\data");
    expect(await store.load()).toEqual({ damaged: false });
    expect(store.get().pinnedFolders).toEqual([]);
    expect(await store.update((w) => pinFolder(w, "C:\\Queries"))).toBe(true);
    const again = createWorkspaceStore(fs, "C:\\data");
    await again.load();
    expect(again.get().pinnedFolders).toEqual(["C:\\Queries"]);
  });
  it("runs quick updates one after another without losing any", async () => {
    const fs = new MemoryFs();
    const store = createWorkspaceStore(fs, "C:\\data");
    await store.load();
    await Promise.all([1, 2, 3].map((i) => store.update((w) => noteFileUsed(w, `C:\\q\\f${String(i)}.sql`))));
    expect(store.get().recentFiles).toHaveLength(3);
  });
  it("keeps working in memory but writes nothing when the file is damaged", async () => {
    const fs = new MemoryFs();
    fs.files.set(FILE, "{ broken");
    const store = createWorkspaceStore(fs, "C:\\data");
    expect(await store.load()).toEqual({ damaged: true });
    expect(await store.update((w) => pinFolder(w, "C:\\Queries"))).toBe(false);
    expect(store.get().pinnedFolders).toEqual(["C:\\Queries"]);
    expect(fs.files.get(FILE)).toBe("{ broken");
  });
  it("reports a failed write and still applies the change in memory", async () => {
    const fs = new MemoryFs();
    const store = createWorkspaceStore(fs, "C:\\data");
    await store.load();
    fs.failNext("rename", "settings.json", 3);
    expect(await store.update((w) => pinFolder(w, "C:\\Queries"))).toBe(false);
    expect(store.get().pinnedFolders).toEqual(["C:\\Queries"]);
  });
});

describe("autosave store", () => {
  it("keeps untitled text and unsaved edits apart, and clears both", async () => {
    const fs = new MemoryFs();
    const store = createAutosaveStore(fs, "C:\\data");
    await store.write("untitled", "tab1", "select 1 from dual");
    await store.write("edit", "tab2", "select 2 from dual");
    expect(await store.read("untitled", "tab1")).toBe("select 1 from dual");
    expect(await store.read("edit", "tab1")).toBeNull();
    expect(fs.files.has("C:\\data\\autosave\\untitled\\tab1.sql")).toBe(true);
    expect(fs.files.has("C:\\data\\autosave\\edits\\tab2.sql")).toBe(true);
    await store.clear("tab1");
    expect(await store.read("untitled", "tab1")).toBeNull();
  });
  it("replaces earlier text and leaves no temp file", async () => {
    const fs = new MemoryFs();
    const store = createAutosaveStore(fs, "C:\\data");
    await store.write("untitled", "t", "one");
    await store.write("untitled", "t", "two");
    expect(await store.read("untitled", "t")).toBe("two");
    expect([...fs.files.keys()].some((k) => k.endsWith(".tmp"))).toBe(false);
  });
  it("keeps the old copy when a write fails part-way", async () => {
    const fs = new MemoryFs();
    const store = createAutosaveStore(fs, "C:\\data");
    await store.write("untitled", "t", "old");
    fs.failNext("writeTextSynced", "t.sql.tmp", 1, true);
    await expect(store.write("untitled", "t", "new text")).rejects.toThrow();
    expect(await store.read("untitled", "t")).toBe("old");
  });
  it("refuses an id that could escape the folder", async () => {
    const store = createAutosaveStore(new MemoryFs(), "C:\\data");
    await expect(store.write("untitled", "..\\..\\evil", "x")).rejects.toThrow();
    await expect(store.read("edit", "a/b")).rejects.toThrow();
  });
});
