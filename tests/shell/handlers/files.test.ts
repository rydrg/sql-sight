import { encodeText } from "../../../src/core/text/encoding";
import { describe, expect, it } from "vitest";
import { setup } from "../../helpers/handlers";

describe("the encoding of a file", () => {
  const path = "C:\\q\\a.sql";
  it("stays the same on Save, and a new file is UTF-8", async () => {
    const s = setup();
    s.files.externalWrite(path, "x");
    s.files.binary.set(path, encodeText("select 'é'", "utf16le"));
    expect(await s.handlers.readFile({ path })).toEqual({ ok: true, value: { text: "select 'é'" } });
    expect(await s.handlers.saveFile({ path, text: "select 'è'" })).toMatchObject({ ok: true });
    expect(s.files.binary.get(path)).toEqual(encodeText("select 'è'", "utf16le"));
  });
  it("is refused when it is not Unicode, and the file cannot be replaced", async () => {
    const s = setup();
    s.files.externalWrite(path, "x");
    s.files.binary.set(path, new Uint8Array([0x63, 0xe9]));
    expect(await s.handlers.readFile({ path })).toMatchObject({ ok: false, error: { kind: "encoding" } });
    expect(await s.handlers.saveFile({ path, text: "new" })).toMatchObject({ ok: false, error: { kind: "not_read" } });
  });
  it("does not matter for a file that is too large to open", async () => {
    const s = setup();
    s.files.externalWrite(path, "x".repeat(5_000_001));
    expect(await s.handlers.readFile({ path })).toMatchObject({ ok: false, error: { kind: "too_large" } });
  });
});

describe("files", () => {
  it("reads allowed file types and reports missing files", async () => {
    const s = setup();
    s.files.files.set("C:\\q\\a.sql", "select 1 from dual");
    expect(await s.handlers.readFile({ path: "C:\\q\\a.sql" })).toEqual({ ok: true, value: { text: "select 1 from dual" } });
    expect(await s.handlers.readFile({ path: "C:\\q\\b.sql" })).toMatchObject({ ok: false, error: { kind: "not_found" } });
  });
  it.each(["C:\\Users\\me\\.ssh\\id_rsa", "C:\\Windows\\win.ini", "C:\\q\\a.exe", "C:\\q\\.sql", "C:\\q\\a.sql.exe"])("refuses to read %s", async (path) => {
    expect(await setup().handlers.readFile({ path })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
  });
  it("saves by temp file then rename, leaving no temp file", async () => {
    const s = setup();
    const r = await s.handlers.saveFile({ path: "C:\\q\\a.sql", text: "select 2 from dual" });
    expect(r).toEqual({ ok: true, value: { path: "C:\\q\\a.sql" } });
    expect(s.files.files.get("C:\\q\\a.sql")).toBe("select 2 from dual");
    expect([...s.files.files.keys()].some((k) => k.endsWith(".sqlsight-tmp"))).toBe(false);
  });
  it("keeps the old file when a save fails halfway", async () => {
    const s = setup();
    s.files.files.set("C:\\q\\a.sql", "old");
    await s.handlers.readFile({ path: "C:\\q\\a.sql" });
    s.files.failNext("writeTextSynced", ".sqlsight-tmp", 1, true);
    const r = await s.handlers.saveFile({ path: "C:\\q\\a.sql", text: "new" });
    expect(r).toMatchObject({ ok: false, error: { kind: "io" } });
    expect(s.files.files.get("C:\\q\\a.sql")).toBe("old");
    expect([...s.files.files.keys()].some((k) => k.endsWith(".sqlsight-tmp"))).toBe(false);
  });
  it("Save As uses the dialog, adds .sql, and handles cancel", async () => {
    const s = setup({ chosenPath: "C:\\q\\new" });
    expect(await s.handlers.saveFile({ path: null, text: "x", suggestedName: "mine.sql" })).toEqual({ ok: true, value: { path: "C:\\q\\new.sql" } });
    expect(s.dialogCalls[0]).toEqual({ defaultName: "mine.sql", kind: "sql" });
    expect(await setup({ chosenPath: null }).handlers.saveFile({ path: null, text: "x" })).toEqual({ ok: true, value: { path: null } });
  });
  it("refuses to save over other file types", async () => {
    expect(await setup().handlers.saveFile({ path: "C:\\Windows\\System32\\x.dll", text: "x" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
    expect(await setup().handlers.saveFile({ path: "C:\\q\\run.bat", text: "x" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
  });
});

describe("opening and the folder scope", () => {
  it("opens a file chosen in the dialog, trusts its folder and lists it as recent", async () => {
    const s = setup({ openPath: "D:\\Elsewhere\\a.sql", pinned: [] });
    s.files.files.set("D:\\Elsewhere\\a.sql", "select 1 from dual");
    const r = await s.handlers.openFile({ path: null });
    expect(r).toEqual({ ok: true, value: { opened: { path: "D:\\Elsewhere\\a.sql", text: "select 1 from dual" } } });
    expect(s.workspace.get().recentFiles).toEqual(["D:\\Elsewhere\\a.sql"]);
    expect(s.workspace.get().trustedFolders).toEqual(["D:\\Elsewhere"]);
    // Later reads in that folder are allowed without the dialog.
    s.files.files.set("D:\\Elsewhere\\b.sql", "select 2 from dual");
    expect(await s.handlers.readFile({ path: "D:\\Elsewhere\\b.sql" })).toMatchObject({ ok: true });
  });
  it("does nothing when the dialog is cancelled", async () => {
    const s = setup({ openPath: null });
    expect(await s.handlers.openFile({ path: null })).toEqual({ ok: true, value: { opened: null } });
    expect(s.workspace.writes).toBe(0);
  });
  it("opens a file in a pinned folder by path", async () => {
    const s = setup();
    s.files.files.set("C:\\q\\a.sql", "select 1 from dual");
    expect(await s.handlers.openFile({ path: "C:\\q\\a.sql" })).toMatchObject({ ok: true, value: { opened: { path: "C:\\q\\a.sql" } } });
  });
  it("refuses a path outside every pinned and trusted folder, without reading it", async () => {
    const s = setup();
    s.files.files.set("C:\\Secrets\\a.sql", "select password from t");
    expect(await s.handlers.openFile({ path: "C:\\Secrets\\a.sql" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
    expect(await s.handlers.readFile({ path: "C:\\Secrets\\a.sql" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
    expect(await s.handlers.saveFile({ path: "C:\\Secrets\\a.sql", text: "x" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
    expect(s.files.files.get("C:\\Secrets\\a.sql")).toBe("select password from t");
  });
  it("refuses a look-alike folder name", async () => {
    const s = setup();
    expect(await s.handlers.readFile({ path: "C:\\q2\\a.sql" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
  });
  it("refuses a dialog choice that is not a .sql or .txt file", async () => {
    const s = setup({ openPath: "C:\\q\\run.bat" });
    expect(await s.handlers.openFile({ path: null })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
    expect(s.workspace.writes).toBe(0);
  });
  it("reports a missing file", async () => {
    const s = setup();
    expect(await s.handlers.openFile({ path: "C:\\q\\gone.sql" })).toMatchObject({ ok: false, error: { kind: "not_found" } });
  });
});

describe("changes made outside the app", () => {
  const path = "C:\\q\\a.sql";
  async function opened() {
    const s = setup();
    s.files.files.set(path, "select 1 from dual");
    await s.handlers.readFile({ path });
    return s;
  }
  it("reports unchanged, modified and deleted files", async () => {
    const s = await opened();
    const state = () => s.handlers.checkFiles({ paths: [path] });
    expect(await state()).toEqual({ ok: true, value: { states: [{ path, state: "unchanged" }] } });
    s.files.externalWrite(path, "select 2 from dual");
    expect(await state()).toEqual({ ok: true, value: { states: [{ path, state: "modified" }] } });
    s.files.files.delete(path);
    expect(await state()).toEqual({ ok: true, value: { states: [{ path, state: "deleted" }] } });
  });
  it("says unknown for files it has not read and for paths outside the allowed folders", async () => {
    const s = await opened();
    const r = await s.handlers.checkFiles({ paths: ["C:\\q\\never_read.sql", "C:\\Secrets\\a.sql"] });
    expect(r).toEqual({ ok: true, value: { states: [{ path: "C:\\q\\never_read.sql", state: "unknown" }, { path: "C:\\Secrets\\a.sql", state: "unknown" }] } });
  });
  it("refuses to save over a file that changed, and keeps the other program's version", async () => {
    const s = await opened();
    s.files.externalWrite(path, "their version");
    const r = await s.handlers.saveFile({ path, text: "my version" });
    expect(r).toMatchObject({ ok: false, error: { kind: "external_change" } });
    expect(s.files.files.get(path)).toBe("their version");
  });
  it("saves over a changed file only when told to, and then trusts the new state", async () => {
    const s = await opened();
    s.files.externalWrite(path, "their version");
    expect(await s.handlers.saveFile({ path, text: "my version", overwriteExternal: true })).toEqual({ ok: true, value: { path } });
    expect(s.files.files.get(path)).toBe("my version");
    expect(await s.handlers.saveFile({ path, text: "my version 2" })).toEqual({ ok: true, value: { path } });
  });
  it("refuses to quietly recreate a deleted file, but can when told to", async () => {
    const s = await opened();
    s.files.files.delete(path);
    expect(await s.handlers.saveFile({ path, text: "mine" })).toMatchObject({ ok: false, error: { kind: "external_change" } });
    expect(await s.handlers.saveFile({ path, text: "mine", overwriteExternal: true })).toMatchObject({ ok: true });
    expect(s.files.files.get(path)).toBe("mine");
  });
  it("saves normally when nothing changed, and leaves no temp file", async () => {
    const s = await opened();
    expect(await s.handlers.saveFile({ path, text: "select 3 from dual" })).toMatchObject({ ok: true });
    expect([...s.files.files.keys()].some((k) => k.endsWith(".sqlsight-tmp"))).toBe(false);
  });
  it("Save As to a new file trusts its folder and records it as recent", async () => {
    const s = setup({ chosenPath: "D:\\New\\fresh", pinned: [] });
    expect(await s.handlers.saveFile({ path: null, text: "select 1 from dual", suggestedName: "q.sql" })).toEqual({ ok: true, value: { path: "D:\\New\\fresh.sql" } });
    expect(s.workspace.get().recentFiles).toEqual(["D:\\New\\fresh.sql"]);
    expect(await s.handlers.saveFile({ path: "D:\\New\\fresh.sql", text: "select 2 from dual" })).toMatchObject({ ok: true });
  });
});

describe("pinned folders", () => {
  it("lists .sql and .txt files in name order, ignoring other files, and marks a missing folder", async () => {
    const s = setup({ pinned: ["C:\\q", "C:\\gone"] });
    for (const name of ["b.sql", "A.sql", "notes.txt", "run.bat", "image.png"]) s.files.files.set(`C:\\q\\${name}`, "x");
    s.files.files.set("C:\\q\\sub\\deep.sql", "x");
    s.files.addDir("C:\\q");
    const r = await s.handlers.getWorkspace({});
    expect(r.ok && r.value.pinned.map((p) => [p.path, p.available, p.files.map((f) => f.name)])).toEqual([
      ["C:\\q", true, ["A.sql", "b.sql", "notes.txt"]],
      ["C:\\gone", false, []],
    ]);
  });
  it("pins the folder chosen in the dialog, and does nothing if cancelled", async () => {
    const s = setup({ pinned: [], folderPath: "D:\\Team Queries" });
    const r = await s.handlers.pinFolder({});
    expect(r.ok && r.value.pinned.map((p) => p.path)).toEqual(["D:\\Team Queries"]);
    const none = setup({ pinned: [], folderPath: null });
    const r2 = await none.handlers.pinFolder({});
    expect(r2.ok && r2.value.pinned).toEqual([]);
  });
  it("unpins a folder, which also stops files there from being opened", async () => {
    const s = setup({ pinned: ["C:\\q"] });
    s.files.files.set("C:\\q\\a.sql", "x");
    const r = await s.handlers.unpinFolder({ path: "C:\\q" });
    expect(r.ok && r.value.pinned).toEqual([]);
    expect(await s.handlers.readFile({ path: "C:\\q\\a.sql" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
  });
  it("lists recent files with their names", async () => {
    const s = setup({ openPath: "C:\\q\\a.sql" });
    s.files.files.set("C:\\q\\a.sql", "x");
    await s.handlers.openFile({ path: null });
    const r = await s.handlers.getWorkspace({});
    expect(r.ok && r.value.recent).toEqual([{ path: "C:\\q\\a.sql", name: "a.sql" }]);
  });
});

describe("files whose text was never read", () => {
  const path = "C:\\q\\a.sql";
  it("are never replaced, not even with the overwrite flag", async () => {
    const s = setup();
    s.files.externalWrite(path, "precious");
    s.files.failNext("readText", "a.sql", 1);
    expect(await s.handlers.readFile({ path })).toMatchObject({ ok: false, error: { kind: "io" } });
    for (const extra of [{}, { overwriteExternal: true }]) {
      expect(await s.handlers.saveFile({ path, text: "", ...extra })).toMatchObject({ ok: false, error: { kind: "not_read" } });
    }
    expect(s.files.files.get(path)).toBe("precious");
    // Once it can be read, it can be saved.
    await s.handlers.readFile({ path });
    expect(await s.handlers.saveFile({ path, text: "new" })).toMatchObject({ ok: true });
  });
  it("are reported as changed when they were missing at first and then came back", async () => {
    const s = setup();
    expect(await s.handlers.readFile({ path })).toMatchObject({ ok: false, error: { kind: "not_found" } });
    s.files.externalWrite(path, "back again");
    expect(await s.handlers.checkFiles({ paths: [path] })).toEqual({ ok: true, value: { states: [{ path, state: "modified" }] } });
    expect(await s.handlers.saveFile({ path, text: "" })).toMatchObject({ ok: false, error: { kind: "external_change" } });
    expect(s.files.files.get(path)).toBe("back again");
  });
});

describe("watching open files", () => {
  it("watches the folder of a file once it is read, opened or saved", async () => {
    const s = setup({ pinned: ["C:\\q"] });
    s.files.files.set("C:\\q\\a.sql", "x");
    await s.handlers.readFile({ path: "C:\\q\\a.sql" });
    await s.handlers.saveFile({ path: "C:\\q\\a.sql", text: "y" });
    expect(s.watched).toEqual(["C:\\q", "C:\\q"]);
  });
  it("does not watch a folder for a file that was refused", async () => {
    const s = setup({ pinned: ["C:\\q"] });
    await s.handlers.readFile({ path: "C:\\Secrets\\a.sql" });
    expect(s.watched).toEqual([]);
  });
});

describe("recent files and the autosave folder", () => {
  it("clears the recent files list", async () => {
    const s = setup();
    s.files.files.set("C:\\q\\a.sql", "x");
    await s.handlers.openFile({ path: "C:\\q\\a.sql" });
    const before = await s.handlers.getWorkspace({});
    expect(before.ok && before.value.recent).toHaveLength(1);
    const after = await s.handlers.clearRecentFiles({});
    expect(after.ok && after.value.recent).toEqual([]);
    expect(s.files.files.get("C:\\q\\a.sql")).toBe("x");
  });
});
