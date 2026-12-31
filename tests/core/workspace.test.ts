import { describe, expect, it } from "vitest";
import { EMPTY_WORKSPACE, forgetRecent, isPathAllowed, MAX_PINNED_FOLDERS, MAX_RECENT_FILES, noteFileUsed, pinFolder, unpinFolder, validateWorkspace } from "../../src/core/workspace/workspace";

describe("validateWorkspace", () => {
  const ok = { schemaVersion: 1, pinnedFolders: ["C:\\Queries"], recentFiles: ["C:\\Queries\\a.sql"], trustedFolders: ["C:\\Queries"] };
  it("accepts a good file", () => {
    expect(validateWorkspace(ok).ok).toBe(true);
    expect(validateWorkspace(EMPTY_WORKSPACE).ok).toBe(true);
  });
  it.each([
    ["not an object", [1]],
    ["unknown field", { ...ok, extra: 1 }],
    ["wrong version", { ...ok, schemaVersion: 2 }],
    ["missing list", { schemaVersion: 1, pinnedFolders: [], recentFiles: [] }],
    ["a non-text path", { ...ok, pinnedFolders: [5] }],
    ["a relative path", { ...ok, pinnedFolders: ["queries"] }],
    ["a path that is not canonical", { ...ok, pinnedFolders: ["C:\\a\\..\\b"] }],
    ["a network path", { ...ok, trustedFolders: ["\\\\server\\share"] }],
    ["too many recent files", { ...ok, recentFiles: Array.from({ length: MAX_RECENT_FILES + 1 }, (_, i) => `C:\\q\\f${String(i)}.sql`) }],
    ["too many pinned folders", { ...ok, pinnedFolders: Array.from({ length: MAX_PINNED_FOLDERS + 1 }, (_, i) => `C:\\q${String(i)}`) }],
  ])("rejects %s", (_n, raw) => {
    expect(validateWorkspace(raw).ok).toBe(false);
  });
});

describe("pinning", () => {
  it("adds a folder once, ignoring case, and removes it", () => {
    const a = pinFolder(EMPTY_WORKSPACE, "C:\\Queries");
    expect(pinFolder(a, "c:\\queries")).toBe(a);
    expect(unpinFolder(a, "C:\\QUERIES").pinnedFolders).toEqual([]);
  });
  it("stops at the maximum", () => {
    let w = EMPTY_WORKSPACE;
    for (let i = 0; i < MAX_PINNED_FOLDERS + 3; i += 1) w = pinFolder(w, `C:\\q${String(i)}`);
    expect(w.pinnedFolders).toHaveLength(MAX_PINNED_FOLDERS);
  });
});

describe("noteFileUsed", () => {
  it("puts the file first, without a duplicate, and trusts its folder", () => {
    let w = noteFileUsed(EMPTY_WORKSPACE, "C:\\Work\\a.sql");
    w = noteFileUsed(w, "C:\\Other\\b.sql");
    w = noteFileUsed(w, "c:\\work\\A.sql");
    expect(w.recentFiles).toEqual(["c:\\work\\A.sql", "C:\\Other\\b.sql"]);
    expect(w.trustedFolders).toEqual(["c:\\work", "C:\\Other"]);
  });
  it("keeps only the newest recent files", () => {
    let w = EMPTY_WORKSPACE;
    for (let i = 0; i < MAX_RECENT_FILES + 4; i += 1) w = noteFileUsed(w, `C:\\q\\f${String(i)}.sql`);
    expect(w.recentFiles).toHaveLength(MAX_RECENT_FILES);
    expect(w.recentFiles[0]).toBe(`C:\\q\\f${String(MAX_RECENT_FILES + 3)}.sql`);
  });
  it("can forget a recent file without untrusting its folder", () => {
    const w = forgetRecent(noteFileUsed(EMPTY_WORKSPACE, "C:\\Work\\a.sql"), "c:\\work\\a.sql");
    expect(w.recentFiles).toEqual([]);
    expect(w.trustedFolders).toEqual(["C:\\Work"]);
  });
});

describe("isPathAllowed", () => {
  const w = noteFileUsed(pinFolder(EMPTY_WORKSPACE, "C:\\Pinned"), "D:\\Picked\\a.sql");
  it("allows paths inside pinned or trusted folders, including subfolders", () => {
    expect(isPathAllowed(w, "C:\\Pinned\\x.sql")).toBe(true);
    expect(isPathAllowed(w, "c:\\pinned\\sub\\deep\\x.sql")).toBe(true);
    expect(isPathAllowed(w, "D:\\Picked\\b.sql")).toBe(true);
  });
  it("refuses everything else, including look-alike folder names", () => {
    expect(isPathAllowed(w, "C:\\PinnedExtra\\x.sql")).toBe(false);
    expect(isPathAllowed(w, "C:\\Windows\\x.sql")).toBe(false);
    expect(isPathAllowed(EMPTY_WORKSPACE, "C:\\Pinned\\x.sql")).toBe(false);
  });
});

describe("recent files and the autosave folder", () => {
  const base = { schemaVersion: 1, pinnedFolders: ["C:\\q"], recentFiles: ["C:\\q\\a.sql", "C:\\q\\b.sql"], trustedFolders: ["C:\\q"] };
  it("clears the recent list and leaves pinned and trusted folders alone", async () => {
    const { clearRecent, validateWorkspace } = await import("../../src/core/workspace/workspace");
    const ok = validateWorkspace({ ...base, autosaveFolder: null });
    if (!ok.ok) throw new Error(ok.message);
    const cleared = clearRecent(ok.value);
    expect(cleared.recentFiles).toEqual([]);
    expect(cleared.pinnedFolders).toEqual(["C:\\q"]);
    expect(cleared.trustedFolders).toEqual(["C:\\q"]);
    expect(clearRecent(cleared)).toBe(cleared);
  });
  it("reads files written before the autosave folder existed, as the default", async () => {
    const { validateWorkspace } = await import("../../src/core/workspace/workspace");
    const r = validateWorkspace(base);
    expect(r.ok && r.value.autosaveFolder).toBeNull();
  });
  it("keeps a good autosave folder and refuses a bad one", async () => {
    const { validateWorkspace } = await import("../../src/core/workspace/workspace");
    const good = validateWorkspace({ ...base, autosaveFolder: "D:\\Unsaved" });
    expect(good.ok && good.value.autosaveFolder).toBe("D:\\Unsaved");
    for (const bad of ["D:\\a\\..\\b", "\\\\server\\share\\x", "relative", 5, ""]) {
      expect(validateWorkspace({ ...base, autosaveFolder: bad }).ok).toBe(false);
    }
  });
});
