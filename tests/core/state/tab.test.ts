import { describe, expect, it } from "vitest";
import {
  canSave,
  needsClosePrompt,
  NEW_UNTITLED_TAB,
  openedFileTab,
  reduceTab,
  type TabEvent,
  type TabState,
} from "../../../src/core/state/tab";

function run(events: TabEvent["type"][], from: TabState = openedFileTab): TabState {
  return events.reduce((s, type) => reduceTab(s, { type }).state, from);
}

describe("tab state machine: saved file", () => {
  it("edit makes it dirty, save makes it clean", () => {
    const dirty = run(["edit"]);
    expect(dirty).toEqual({ status: "dirty", hasFile: true, hasUnsavedEdits: true });
    expect(run(["edit", "save"])).toEqual(openedFileTab);
  });
  it("flags an outside change and refuses a normal save", () => {
    const s = run(["edit", "external_change"]);
    expect(s.status).toBe("external_modified");
    expect(s.hasUnsavedEdits).toBe(true);
    expect(canSave(s)).toBe(false);
    expect(reduceTab(s, { type: "save" }).accepted).toBe(false);
  });
  it("flags a deletion and refuses a normal save", () => {
    const s = run(["external_delete"]);
    expect(s.status).toBe("external_deleted");
    expect(reduceTab(s, { type: "save" }).accepted).toBe(false);
  });
  it("keeps the flag while the user keeps typing", () => {
    expect(run(["external_change", "edit", "edit"]).status).toBe("external_modified");
  });
  it("overwrite is the explicit way past an outside change or deletion", () => {
    expect(run(["external_change", "overwrite"])).toEqual(openedFileTab);
    expect(run(["edit", "external_delete", "overwrite"])).toEqual(openedFileTab);
  });
  it("reload takes the disk version and drops edits", () => {
    expect(run(["edit", "external_change", "reload"])).toEqual(openedFileTab);
  });
  it("cannot reload a deleted file", () => {
    expect(reduceTab(run(["external_delete"]), { type: "reload" }).accepted).toBe(false);
  });
  it("keep_mine leaves the text as unsaved work", () => {
    expect(run(["external_change", "keep_mine"])).toEqual({ status: "dirty", hasFile: true, hasUnsavedEdits: true });
    expect(run(["external_delete", "keep_mine"]).status).toBe("dirty");
  });
  it("a deleted file that reappears changed becomes modified", () => {
    expect(run(["external_delete", "external_change"]).status).toBe("external_modified");
  });
  it("save_as works from any state and detaches the flag", () => {
    expect(run(["edit", "external_change", "save_as"])).toEqual(openedFileTab);
  });
  it.each(["overwrite", "reload", "keep_mine"] as const)("rejects %s on a clean tab", (type) => {
    expect(reduceTab(openedFileTab, { type }).accepted).toBe(false);
  });
  it("repeated outside events are no-ops", () => {
    expect(reduceTab(run(["external_change"]), { type: "external_change" }).accepted).toBe(false);
    expect(reduceTab(run(["external_delete"]), { type: "external_delete" }).accepted).toBe(false);
  });
});

describe("tab state machine: a file that could not be read", () => {
  it("cannot be saved, overwritten, kept or reloaded, only read again or saved as", () => {
    const s = run(["read_failed", "edit"]);
    expect(s).toEqual({ status: "unreadable", hasFile: true, hasUnsavedEdits: true });
    expect(canSave(s)).toBe(false);
    for (const type of ["save", "overwrite", "keep_mine", "reload", "external_change"] as const) expect(reduceTab(s, { type }).accepted).toBe(false);
    expect(run(["save_as"], s)).toEqual(openedFileTab);
  });
  it("is clean once read, or flagged when there is unsaved text", () => {
    expect(run(["read_failed", "read_again"])).toEqual(openedFileTab);
    expect(run(["read_failed", "edit", "read_again"])).toEqual({ status: "external_modified", hasFile: true, hasUnsavedEdits: true });
    expect(reduceTab(openedFileTab, { type: "read_again" }).accepted).toBe(false);
    expect(reduceTab(NEW_UNTITLED_TAB, { type: "read_failed" }).accepted).toBe(false);
  });
});

describe("tab state machine: untitled", () => {
  it("cannot be saved to a file it does not have, and ignores outside events", () => {
    const dirty = run(["edit"], NEW_UNTITLED_TAB);
    expect(dirty).toEqual({ status: "dirty", hasFile: false, hasUnsavedEdits: true });
    expect(canSave(dirty)).toBe(false);
    expect(reduceTab(dirty, { type: "save" }).accepted).toBe(false);
    expect(reduceTab(dirty, { type: "external_change" }).accepted).toBe(false);
    expect(reduceTab(dirty, { type: "external_delete" }).accepted).toBe(false);
    expect(reduceTab(dirty, { type: "overwrite" }).accepted).toBe(false);
  });
  it("save_as gives it a file", () => {
    expect(run(["edit", "save_as"], NEW_UNTITLED_TAB)).toEqual(openedFileTab);
  });
});

describe("close prompt", () => {
  it("is needed for anything unsaved or out of step with disk", () => {
    expect(needsClosePrompt(openedFileTab)).toBe(false);
    expect(needsClosePrompt(NEW_UNTITLED_TAB)).toBe(false);
    expect(needsClosePrompt(run(["edit"]))).toBe(true);
    expect(needsClosePrompt(run(["external_change"]))).toBe(true);
    expect(needsClosePrompt(run(["external_delete"]))).toBe(true);
  });
});
