import { describe, expect, it } from "vitest";
import type { TabStatus } from "../../src/core/state/tab";
import { beforeSave, documentsReducer, initialDocuments, needsCloseConfirm, safeToClose } from "../../src/ui/logic/documents";
import type { DocumentsAction, DocumentsState } from "../../src/ui/logic/documents";

const apply = (state: DocumentsState, ...actions: DocumentsAction[]): DocumentsState => actions.reduce(documentsReducer, state);
const start = initialDocuments("a");

describe("documents", () => {
  it("starts with one empty Untitled-1 tab that is clean", () => {
    expect(start.docs).toHaveLength(1);
    expect(start.docs[0]).toMatchObject({ id: "a", title: "Untitled-1", text: "", environmentId: null, filePath: null });
    expect(start.docs[0]?.tab.hasUnsavedEdits).toBe(false);
    expect(start.activeId).toBe("a");
  });

  it("opens new tabs as the next Untitled number and activates them", () => {
    const s = apply(start, { type: "new", id: "b", environmentId: "env-1" });
    expect(s.docs.map((d) => d.title)).toEqual(["Untitled-1", "Untitled-2"]);
    expect(s.activeId).toBe("b");
    expect(s.docs[1]?.environmentId).toBe("env-1");
  });

  it("never reuses an Untitled number after a tab closes", () => {
    const s = apply(start, { type: "new", id: "b", environmentId: null }, { type: "close", id: "b", replacementId: "x" }, { type: "new", id: "c", environmentId: null });
    expect(s.docs.map((d) => d.title)).toEqual(["Untitled-1", "Untitled-3"]);
  });

  it("ignores a second tab with an id that already exists", () => {
    const s = apply(start, { type: "new", id: "a", environmentId: null });
    expect(s).toBe(start);
  });

  it("marks a tab dirty when its text changes, and not when it is set to the same text", () => {
    const edited = apply(start, { type: "edit", id: "a", text: "select 1 from dual" });
    expect(edited.docs[0]?.tab).toMatchObject({ status: "dirty", hasUnsavedEdits: true });
    const same = documentsReducer(edited, { type: "edit", id: "a", text: "select 1 from dual" });
    expect(same).toBe(edited);
  });

  it("ignores actions for a tab that does not exist", () => {
    expect(documentsReducer(start, { type: "edit", id: "zzz", text: "x" })).toBe(start);
    expect(documentsReducer(start, { type: "activate", id: "zzz" })).toBe(start);
    expect(documentsReducer(start, { type: "setEnvironment", id: "zzz", environmentId: "e" })).toBe(start);
    expect(documentsReducer(start, { type: "close", id: "zzz", replacementId: "q" })).toBe(start);
  });

  it("keeps each tab's own environment", () => {
    const s = apply(start, { type: "new", id: "b", environmentId: null }, { type: "setEnvironment", id: "a", environmentId: "env-1" }, { type: "setEnvironment", id: "b", environmentId: "env-2" });
    expect(s.docs.map((d) => d.environmentId)).toEqual(["env-1", "env-2"]);
  });

  describe("closing", () => {
    const three = apply(start, { type: "new", id: "b", environmentId: null }, { type: "new", id: "c", environmentId: null });

    it("activates the tab to the right, else the one to the left", () => {
      const middle = apply(three, { type: "activate", id: "b" }, { type: "close", id: "b", replacementId: "x" });
      expect(middle.activeId).toBe("c");
      const last = apply(three, { type: "close", id: "c", replacementId: "x" });
      expect(last.activeId).toBe("b");
    });

    it("keeps the active tab when a different tab closes", () => {
      const s = apply(three, { type: "close", id: "a", replacementId: "x" });
      expect(s.activeId).toBe("c");
      expect(s.docs.map((d) => d.id)).toEqual(["b", "c"]);
    });

    it("opens a fresh Untitled tab when the last tab closes", () => {
      const s = apply(start, { type: "close", id: "a", replacementId: "r" });
      expect(s.docs).toHaveLength(1);
      expect(s.docs[0]).toMatchObject({ id: "r", title: "Untitled-2", text: "" });
      expect(s.activeId).toBe("r");
    });
  });

  describe("needsCloseConfirm", () => {
    it("asks only when there is text that is not saved", () => {
      const empty = start.docs[0];
      const typed = apply(start, { type: "edit", id: "a", text: "select 1 from dual" }).docs[0];
      const blank = apply(start, { type: "edit", id: "a", text: "  \n " }).docs[0];
      if (empty === undefined || typed === undefined || blank === undefined) throw new Error("missing doc");
      expect(needsCloseConfirm(empty)).toBe(false);
      expect(needsCloseConfirm(typed)).toBe(true);
      expect(needsCloseConfirm(blank)).toBe(false);
    });
    it("lets a tab close after a save only when the file has its newest text", () => {
      const typed = apply(start, { type: "edit", id: "a", text: "newest" }).docs[0];
      if (typed === undefined || start.docs[0] === undefined) throw new Error("missing doc");
      expect(safeToClose(typed, "newest")).toBe(true);
      expect(safeToClose(typed, "older")).toBe(false);
      expect(safeToClose(typed, undefined)).toBe(false);
      expect(safeToClose(start.docs[0], undefined)).toBe(true);
    });
  });

  it("remembers bind values per tab", () => {
    const s = apply(start, { type: "setBinds", id: "a", binds: { p: { kind: "number", text: "5" } } });
    expect(s.docs[0]?.binds).toEqual({ p: { kind: "number", text: "5" } });
  });
});

import { autosaveStatus, baseName, planAutosave, restoreDoc, sessionFromDocs } from "../../src/ui/logic/documents";
import type { Doc } from "../../src/ui/logic/documents";

describe("opening files", () => {
  it("replaces a lone untouched Untitled tab", () => {
    const s = documentsReducer(start, { type: "open", id: "f", path: "C:\\q\\a.sql", text: "select 1 from dual", environmentId: "e" });
    expect(s.docs).toHaveLength(1);
    expect(s.docs[0]).toMatchObject({ id: "f", title: "a.sql", filePath: "C:\\q\\a.sql", text: "select 1 from dual", environmentId: "e" });
    expect(s.docs[0]?.tab).toMatchObject({ status: "clean", hasFile: true, hasUnsavedEdits: false });
    expect(s.activeId).toBe("f");
  });
  it("keeps an Untitled tab that has text, and adds the file beside it", () => {
    const typed = apply(start, { type: "edit", id: "a", text: "select 1 from dual" });
    const s = documentsReducer(typed, { type: "open", id: "f", path: "C:\\q\\a.sql", text: "x", environmentId: null });
    expect(s.docs.map((d) => d.id)).toEqual(["a", "f"]);
  });
  it("shows a file that is already open instead of opening it twice, ignoring case", () => {
    const once = documentsReducer(start, { type: "open", id: "f", path: "C:\\q\\a.sql", text: "x", environmentId: null });
    const withOther = apply(once, { type: "new", id: "n", environmentId: null });
    const again = documentsReducer(withOther, { type: "open", id: "g", path: "c:\\Q\\A.SQL", text: "x", environmentId: null });
    expect(again.docs).toHaveLength(2);
    expect(again.activeId).toBe("f");
  });
  it("names a file tab from its path", () => {
    expect(baseName("C:\\a\\b\\c.sql")).toBe("c.sql");
    expect(baseName("c.sql")).toBe("c.sql");
  });
});

describe("saving", () => {
  const opened = documentsReducer(start, { type: "open", id: "f", path: "C:\\q\\a.sql", text: "one", environmentId: null });
  it("makes a dirty file tab clean", () => {
    const s = apply(opened, { type: "edit", id: "f", text: "two" }, { type: "saved", id: "f", path: "C:\\q\\a.sql", savedText: "two" });
    expect(s.docs[0]?.tab).toMatchObject({ status: "clean", hasUnsavedEdits: false });
  });
  it("gives an Untitled tab its file and name on the first save", () => {
    const typed = apply(start, { type: "edit", id: "a", text: "select 1 from dual" }, { type: "saved", id: "a", path: "C:\\q\\new.sql", savedText: "select 1 from dual" });
    expect(typed.docs[0]).toMatchObject({ title: "new.sql", filePath: "C:\\q\\new.sql" });
    expect(typed.docs[0]?.tab).toMatchObject({ status: "clean", hasFile: true, hasUnsavedEdits: false });
  });
  it("Save As to another file renames the tab", () => {
    const s = documentsReducer(opened, { type: "saved", id: "f", path: "C:\\q\\copy.sql", savedText: "one" });
    expect(s.docs[0]).toMatchObject({ title: "copy.sql", filePath: "C:\\q\\copy.sql" });
  });
  it("stays unsaved when the person typed while the file was being written", () => {
    const s = apply(opened, { type: "edit", id: "f", text: "two" }, { type: "edit", id: "f", text: "three" }, { type: "saved", id: "f", path: "C:\\q\\a.sql", savedText: "two" });
    expect(s.docs[0]?.tab.hasUnsavedEdits).toBe(true);
  });
  it("clears the external flag after a confirmed overwrite", () => {
    const s = apply(opened, { type: "external", id: "f", kind: "modified" }, { type: "saved", id: "f", path: "C:\\q\\a.sql", savedText: "one" });
    expect(s.docs[0]?.tab).toMatchObject({ status: "clean", hasUnsavedEdits: false });
  });
});

describe("changes outside the app", () => {
  const opened = documentsReducer(start, { type: "open", id: "f", path: "C:\\q\\a.sql", text: "one", environmentId: null });
  it("flags a changed or deleted file", () => {
    expect(documentsReducer(opened, { type: "external", id: "f", kind: "modified" }).docs[0]?.tab.status).toBe("external_modified");
    expect(documentsReducer(opened, { type: "external", id: "f", kind: "deleted" }).docs[0]?.tab.status).toBe("external_deleted");
  });
  it("does not flag an Untitled tab", () => {
    expect(documentsReducer(start, { type: "external", id: "a", kind: "modified" })).toBe(start);
  });
  it("reload replaces the text, bumps the revision and clears the flag", () => {
    const flagged = apply(opened, { type: "edit", id: "f", text: "mine" }, { type: "external", id: "f", kind: "modified" });
    const s = documentsReducer(flagged, { type: "reloaded", id: "f", text: "theirs" });
    expect(s.docs[0]).toMatchObject({ text: "theirs", revision: 1 });
    expect(s.docs[0]?.tab).toMatchObject({ status: "clean", hasUnsavedEdits: false });
  });
  it("ignores a reload when nothing changed on disk", () => {
    expect(documentsReducer(opened, { type: "reloaded", id: "f", text: "x" })).toBe(opened);
  });
  it("keeping my version leaves the text and counts as unsaved", () => {
    const s = apply(opened, { type: "external", id: "f", kind: "modified" }, { type: "keepMine", id: "f" });
    expect(s.docs[0]).toMatchObject({ text: "one", revision: 0 });
    expect(s.docs[0]?.tab).toMatchObject({ status: "dirty", hasUnsavedEdits: true });
  });
});

describe("restoreDoc", () => {
  const fileTab = { id: "t1", title: "a.sql", filePath: "C:\\q\\a.sql", environmentId: "e1" };
  const untitledTab = { id: "t2", title: "Untitled-4", filePath: null, environmentId: null };
  it("restores an untitled tab from its autosave, as unsaved", () => {
    const d = restoreDoc(untitledTab, null, "select 1 from dual");
    expect(d).toMatchObject({ id: "t2", title: "Untitled-4", text: "select 1 from dual", filePath: null });
    expect(d.tab.hasUnsavedEdits).toBe(true);
  });
  it("restores an empty untitled tab as clean", () => {
    expect(restoreDoc(untitledTab, null, null).tab.hasUnsavedEdits).toBe(false);
  });
  it("restores a file tab from disk as clean", () => {
    const d = restoreDoc(fileTab, { kind: "text", text: "disk" }, null);
    expect(d).toMatchObject({ text: "disk", filePath: "C:\\q\\a.sql", environmentId: "e1" });
    expect(d.tab).toMatchObject({ status: "clean", hasUnsavedEdits: false });
  });
  it("prefers unsaved autosave text over the file, as unsaved", () => {
    const d = restoreDoc(fileTab, { kind: "text", text: "disk" }, "my unsaved edits");
    expect(d.text).toBe("my unsaved edits");
    expect(d.tab).toMatchObject({ status: "dirty", hasUnsavedEdits: true });
  });
  it("ignores an autosave identical to the file", () => {
    expect(restoreDoc(fileTab, { kind: "text", text: "same" }, "same").tab.hasUnsavedEdits).toBe(false);
  });
  it("shows a missing file as deleted, keeping any autosave text", () => {
    const d = restoreDoc(fileTab, { kind: "missing" }, "rescued");
    expect(d.text).toBe("rescued");
    expect(d.tab.status).toBe("external_deleted");
    expect(d.tab.hasUnsavedEdits).toBe(true);
    expect(restoreDoc(fileTab, null, null).tab.status).toBe("external_deleted");
  });
});

describe("a file that could not be read", () => {
  const fileTab = { id: "f", title: "a.sql", filePath: "C:\\q\\a.sql", environmentId: null };
  const unread = (copy: string | null): DocumentsState => documentsReducer(start, { type: "restore", docs: [restoreDoc(fileTab, { kind: "unreadable" }, copy)], activeId: "f" });
  it("is not shown as deleted, and keeps the unsaved text", () => {
    expect(unread(null).docs[0]).toMatchObject({ text: "", tab: { status: "unreadable", hasUnsavedEdits: false } });
    expect(unread("mine").docs[0]).toMatchObject({ text: "mine", tab: { status: "unreadable", hasUnsavedEdits: true } });
  });
  it("shows its text when it can be read again", () => {
    expect(documentsReducer(unread(null), { type: "readAgain", id: "f", text: "disk" }).docs[0]).toMatchObject({ text: "disk", revision: 1, tab: { status: "clean" } });
  });
  it("keeps unsaved text and flags the file when both have different text", () => {
    expect(documentsReducer(unread("mine"), { type: "readAgain", id: "f", text: "disk" }).docs[0]).toMatchObject({ text: "mine", tab: { status: "external_modified", hasUnsavedEdits: true } });
    expect(documentsReducer(unread("same"), { type: "readAgain", id: "f", text: "same" }).docs[0]?.tab).toMatchObject({ status: "clean", hasUnsavedEdits: false });
  });
  it("ignores readAgain for a tab that was read", () => {
    const s = documentsReducer(start, { type: "edit", id: "a", text: "mine" });
    expect(documentsReducer(s, { type: "readAgain", id: "a", text: "other" })).toBe(s);
  });
  it("becomes a normal tab after Save as", () => {
    const s = documentsReducer(unread("mine"), { type: "saved", id: "f", path: "C:\\q\\a.sql", savedText: "mine" });
    expect(s.docs[0]?.tab).toMatchObject({ status: "clean", hasUnsavedEdits: false });
  });
});

describe("recover", () => {
  const copy = (id: string) => restoreDoc({ id, title: "Untitled", filePath: null, environmentId: null }, null, id);
  it("adds the tabs under free Untitled numbers, in place of the first blank tab", () => {
    const s = documentsReducer(start, { type: "recover", docs: [copy("x"), copy("y")] });
    expect(s.docs.map((d) => [d.title, d.text])).toEqual([["Untitled-2", "x"], ["Untitled-3", "y"]]);
    expect(s).toMatchObject({ activeId: "x", nextUntitled: 4 });
  });
  it("keeps tabs that hold text, and does nothing without copies", () => {
    const typed = documentsReducer(start, { type: "edit", id: "a", text: "typed" });
    expect(documentsReducer(typed, { type: "recover", docs: [copy("x")] }).docs.map((d) => d.text)).toEqual(["typed", "x"]);
    expect(documentsReducer(start, { type: "recover", docs: [] })).toBe(start);
  });
});

describe("restore and sessionFromDocs", () => {
  it("keeps text that was typed before the restore was ready", () => {
    const typed = documentsReducer(start, { type: "edit", id: "a", text: "early" });
    const old = restoreDoc({ id: "t2", title: "Untitled-1", filePath: null, environmentId: null }, null, "old");
    const s = documentsReducer(typed, { type: "restore", docs: [old], activeId: "t2" });
    expect(s.docs.map((d) => [d.title, d.text])).toEqual([["Untitled-1", "old"], ["Untitled-2", "early"]]);
    expect(s).toMatchObject({ activeId: "a", nextUntitled: 3 });
  });
  it("replaces the tabs and keeps numbering ahead of restored Untitled names", () => {
    const restored = restoreDoc({ id: "t2", title: "Untitled-4", filePath: null, environmentId: null }, null, null);
    const s = documentsReducer(start, { type: "restore", docs: [restored], activeId: "t2" });
    expect(s.docs.map((d) => d.id)).toEqual(["t2"]);
    expect(s.nextUntitled).toBe(5);
    const withNew = documentsReducer(s, { type: "new", id: "n", environmentId: null });
    expect(withNew.docs[1]?.title).toBe("Untitled-5");
  });
  it("falls back to the first tab when the saved active tab is gone, and ignores an empty restore", () => {
    const d = restoreDoc({ id: "t2", title: "Untitled-1", filePath: null, environmentId: null }, null, null);
    expect(documentsReducer(start, { type: "restore", docs: [d], activeId: "zzz" }).activeId).toBe("t2");
    expect(documentsReducer(start, { type: "restore", docs: [], activeId: "a" })).toBe(start);
  });
  it("describes the tabs without any text", () => {
    const typed = apply(start, { type: "edit", id: "a", text: "select secret from t" }, { type: "setEnvironment", id: "a", environmentId: "e1" });
    const session = sessionFromDocs(typed);
    expect(session).toEqual({ schemaVersion: 1, activeTabId: "a", tabs: [{ id: "a", title: "Untitled-1", filePath: null, environmentId: "e1" }] });
    expect(JSON.stringify(session)).not.toContain("secret");
  });
});

describe("planAutosave", () => {
  const doc = (over: Partial<Doc>): Doc => ({ ...start.docs[0], ...over }) as Doc;
  const dirty = (text: string, hasFile = false): Doc =>
    doc({ id: hasFile ? "f" : "a", text, tab: { status: "dirty", hasFile, hasUnsavedEdits: true } });
  it("writes a copy for unsaved text, as untitled or as edits to a file", () => {
    expect(planAutosave([dirty("select 1 from dual")], new Map())).toEqual([{ type: "write", docId: "a", kind: "untitled", text: "select 1 from dual", filePath: null }]);
    expect(planAutosave([dirty("select 2 from dual", true)], new Map())).toEqual([{ type: "write", docId: "f", kind: "edit", text: "select 2 from dual", filePath: null }]);
  });
  it("does not write the same text twice", () => {
    expect(planAutosave([dirty("same")], new Map([["a", "same"]]))).toEqual([]);
  });
  it("writes again when the text changed", () => {
    expect(planAutosave([dirty("newer")], new Map([["a", "older"]]))).toHaveLength(1);
  });
  it("clears the copy of a tab that was saved or emptied", () => {
    expect(planAutosave([doc({ id: "a" })], new Map([["a", "old copy"]]))).toEqual([{ type: "clear", docId: "a" }]);
    expect(planAutosave([dirty("")], new Map([["a", "old copy"]]))).toEqual([{ type: "clear", docId: "a" }]);
  });
  it("clears the copy of a tab that was closed", () => {
    expect(planAutosave([doc({ id: "a" })], new Map([["gone", "text"]]))).toEqual([{ type: "clear", docId: "gone" }]);
  });
  it("does nothing for a clean tab that never had a copy", () => {
    expect(planAutosave([doc({})], new Map())).toEqual([]);
  });
});

describe("replace", () => {
  it("replaces the text, bumps the revision and counts as an edit", () => {
    const opened = documentsReducer(start, { type: "open", id: "f", path: "C:\\q\\a.sql", text: "select 1 from dual", environmentId: null });
    const s = documentsReducer(opened, { type: "replace", id: "f", text: "select\n  1\nfrom\n  dual" });
    expect(s.docs[0]).toMatchObject({ text: "select\n  1\nfrom\n  dual", revision: 1 });
    expect(s.docs[0]?.tab).toMatchObject({ status: "dirty", hasUnsavedEdits: true });
  });
  it("does nothing when the text is the same", () => {
    const typed = apply(start, { type: "edit", id: "a", text: "select 1 from dual" });
    expect(documentsReducer(typed, { type: "replace", id: "a", text: "select 1 from dual" })).toBe(typed);
  });
});

describe("moving tabs", () => {
  const four = apply(start, { type: "new", id: "b", environmentId: null }, { type: "new", id: "c", environmentId: null }, { type: "new", id: "d", environmentId: null });
  const order = (s: DocumentsState): string => s.docs.map((d) => d.id).join("");

  it("moves a tab before another tab", () => {
    expect(order(apply(four, { type: "move", id: "d", beforeId: "b" }))).toBe("adbc");
    expect(order(apply(four, { type: "move", id: "a", beforeId: "c" }))).toBe("bacd");
  });
  it("moves a tab to the end when there is no tab to go before", () => {
    expect(order(apply(four, { type: "move", id: "a", beforeId: null }))).toBe("bcda");
  });
  it("keeps the same active tab and each tab's text and state", () => {
    const edited = apply(four, { type: "edit", id: "b", text: "select 1" }, { type: "activate", id: "c" });
    const moved = apply(edited, { type: "move", id: "b", beforeId: null });
    expect(moved.activeId).toBe("c");
    expect(moved.docs.find((d) => d.id === "b")?.text).toBe("select 1");
    expect(moved.docs.find((d) => d.id === "b")?.tab.hasUnsavedEdits).toBe(true);
  });
  it("changes nothing when the move would not change the order, or names a tab that is not there", () => {
    expect(apply(four, { type: "move", id: "b", beforeId: "c" })).toBe(four);
    expect(apply(four, { type: "move", id: "b", beforeId: "b" })).toBe(four);
    expect(apply(four, { type: "move", id: "d", beforeId: null })).toBe(four);
    expect(apply(four, { type: "move", id: "zzz", beforeId: "a" })).toBe(four);
    expect(apply(four, { type: "move", id: "a", beforeId: "zzz" })).toBe(four);
  });
  it("never loses or repeats a tab", () => {
    let s = four;
    for (const [id, beforeId] of [["a", "d"], ["c", null], ["b", "a"], ["d", "c"]] as const) s = apply(s, { type: "move", id, beforeId });
    expect(s.docs.map((d) => d.id).sort().join("")).toBe("abcd");
  });
});

describe("cursor and scroll", () => {
  const view = { line: 5, column: 3, scrollTop: 120 };
  it("is remembered without making the tab dirty", () => {
    const s = documentsReducer(start, { type: "view", id: "a", view });
    expect(s.docs[0]?.view).toEqual(view);
    expect(s.docs[0]?.tab.hasUnsavedEdits).toBe(false);
  });
  it("returns the same state when nothing moved, or the tab is unknown", () => {
    const once = documentsReducer(start, { type: "view", id: "a", view });
    expect(documentsReducer(once, { type: "view", id: "a", view: { ...view } })).toBe(once);
    expect(documentsReducer(once, { type: "view", id: "zzz", view })).toBe(once);
  });
  it("goes into the session file and comes back on restore", () => {
    const s = documentsReducer(start, { type: "view", id: "a", view });
    const session = sessionFromDocs(s);
    expect(session.tabs[0]?.view).toEqual(view);
    expect(restoreDoc(session.tabs[0] as (typeof session.tabs)[number], null, null).view).toEqual(view);
  });
  it("is left out of the session file until a position is known, and restores as null", () => {
    const session = sessionFromDocs(start);
    expect("view" in (session.tabs[0] ?? {})).toBe(false);
    expect(restoreDoc(session.tabs[0] as (typeof session.tabs)[number], null, null).view).toBeNull();
  });
  it("never puts text in the session file", () => {
    const s = apply(start, { type: "edit", id: "a", text: "select secret from t" }, { type: "view", id: "a", view });
    expect(JSON.stringify(sessionFromDocs(s))).not.toContain("secret");
  });
});

describe("autosaveStatus", () => {
  const doc = (id: string, text: string, hasUnsavedEdits = true): Doc => ({ ...start.docs[0], id, text, tab: { status: hasUnsavedEdits ? "dirty" : "clean", hasFile: false, hasUnsavedEdits } }) as Doc;
  const progress = (written: [string, string][] = [], failed: string[] = []) => ({ written: new Map(written), failed: new Set(failed) });
  it("says saved only when exactly the text on screen was written", () => {
    expect(autosaveStatus([doc("a", "new")], "a", progress())).toBe("saving");
    expect(autosaveStatus([doc("a", "new")], "a", progress([["a", "old"]]))).toBe("saving");
    expect(autosaveStatus([doc("a", "new")], "a", progress([["a", "new"]]))).toBe("saved");
  });
  it("says nothing when there is nothing to save", () => {
    expect(autosaveStatus([doc("a", "")], "a", progress())).toBe("none");
    expect(autosaveStatus([doc("a", "text", false)], "a", progress())).toBe("none");
    expect(autosaveStatus([], "a", progress())).toBe("none");
  });
  it("keeps saying failed, whatever tab is shown, until the text is written, saved or closed", () => {
    const docs = [doc("a", "new"), doc("b", "fine")];
    const failed = progress([["b", "fine"]], ["a"]);
    expect(autosaveStatus(docs, "a", failed)).toBe("failed");
    expect(autosaveStatus(docs, "b", failed)).toBe("failed");
    expect(autosaveStatus([doc("a", "newer"), doc("b", "fine")], "b", failed)).toBe("failed");
    expect(autosaveStatus(docs, "a", progress([["a", "new"], ["b", "fine"]]))).toBe("saved");
    expect(autosaveStatus([doc("a", "new", false), doc("b", "fine")], "b", failed)).toBe("saved");
    expect(autosaveStatus([doc("b", "fine")], "b", failed)).toBe("saved");
  });
});

describe("before a save", () => {
  const save = { asNew: false, overwrite: false };
  const doc = (status: TabStatus, filePath: string | null = "C:\\q\\a.sql") => ({ filePath, tab: { status, hasFile: filePath !== null, hasUnsavedEdits: true } });
  it("writes a file that nobody else changed, and an Untitled tab", () => {
    expect(beforeSave(doc("dirty"), save)).toBe("write");
    expect(beforeSave(doc("clean"), save)).toBe("write");
    expect(beforeSave(doc("dirty", null), save)).toBe("write");
  });
  it.each<TabStatus>(["external_modified", "external_deleted"])("asks first when the file is %s, and writes after a yes", (status) => {
    expect(beforeSave(doc(status), save)).toBe("ask");
    expect(beforeSave(doc(status), { ...save, overwrite: true })).toBe("write");
  });
  it("never replaces a file that could not be read, also after a yes", () => {
    expect(beforeSave(doc("unreadable"), save)).toBe("refuse");
    expect(beforeSave(doc("unreadable"), { ...save, overwrite: true })).toBe("refuse");
  });
  it.each<TabStatus>(["external_modified", "external_deleted", "unreadable"])("lets Save As write a new file when the old one is %s", (status) => {
    expect(beforeSave(doc(status), { ...save, asNew: true })).toBe("write");
  });
});
