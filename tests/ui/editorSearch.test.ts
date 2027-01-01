import { afterEach, describe, expect, it, vi } from "vitest";
import { createEditorSearch, MarkStore } from "../../src/ui/editorSearch";
import { asEditor, asModel, FakeEditor, FakeModel } from "../helpers/fakeEditor";

const ANY = { matchCase: false, wholeWord: false, wrap: true };
const setup = (text: string) => {
  const model = new FakeModel(text);
  const editor = new FakeEditor(model);
  const marks = new MarkStore({ inlineClassName: "search-mark" });
  return { model, editor, marks, search: createEditorSearch(asEditor(editor), marks, " ,") };
};

describe("finding", () => {
  it("selects match after match, over more than one line, and goes around", () => {
    const { editor, search } = setup("emp a\nEMP b\nemp c");
    const starts = [1, 2, 3, 4].map(() => { search.step("emp", ANY, false); return editor.selected[0]; });
    expect(starts).toEqual([0, 6, 12, 0]);
    search.step("emp", ANY, true);
    expect(editor.selected[0]).toBe(12);
  });
  it("counts the matches, says which one is selected, and paints that one differently", () => {
    const { editor, search } = setup("a b a b a");
    search.highlight("a", ANY);
    search.step("a", ANY, false);
    search.step("a", ANY, false);
    expect(search.position()).toEqual({ at: 1, total: 3 });
    expect(editor.highlights.map((h) => h.options.inlineClassName)).toEqual(["search-match", "search-match search-match-active", "search-match"]);
    search.highlight("", ANY);
    expect(search.position().total).toBe(0);
    expect(editor.highlights).toEqual([]);
  });
  it("leaves the selection alone when there is no match, no text to find, or no tab", () => {
    const { editor, search } = setup("select 1");
    expect(search.step("zzz", ANY, false)).toEqual({ kind: "none" });
    expect(search.step("", ANY, false)).toEqual({ kind: "none" });
    expect(editor.selected).toEqual([0, 0]);
    editor.model = null;
    expect(search.step("select", ANY, false)).toEqual({ kind: "none" });
    expect(search.replaceAll("select", "x", ANY)).toBe(0);
    expect(search.mark("select", ANY)).toBe(0);
    expect(search.selectedText()).toBe("");
  });
});

describe("replacing", () => {
  it("only selects the first time, then replaces the selected match and goes on", () => {
    const { model, search } = setup("x id, id");
    expect(search.replace("id", "key", ANY)).toMatchObject({ replaced: false, step: { kind: "found" } });
    expect(model.text).toBe("x id, id");
    expect(search.replace("id", "key", ANY).replaced).toBe(true);
    expect(model.text).toBe("x key, id");
    expect(search.selectedText()).toBe("id");
  });
  it("does not replace again inside the new text", () => {
    const { model, editor, search } = setup("id id");
    editor.selected = [0, 2];
    search.replace("id", "id_id", ANY);
    search.replace("id", "id_id", ANY);
    expect(model.text).toBe("id_id id_id");
  });
  it("replaces every match in one undo step, also with a longer text", () => {
    const { model, editor, search } = setup("a,\na,\na");
    expect(search.replaceAll("a", "long_name", ANY)).toBe(3);
    expect(model.text).toBe("long_name,\nlong_name,\nlong_name");
    expect(editor.undoSteps).toEqual(["a,\na,\na", model.text]);
  });
  it("makes no undo step when nothing matches", () => {
    const { editor, search } = setup("a");
    expect(search.replaceAll("b", "c", ANY)).toBe(0);
    expect(editor.undoSteps).toEqual([]);
  });
});

describe("marks", () => {
  it("are added to those of an earlier search, each place one time, and cleared together", () => {
    const { model, marks, search } = setup("ab cd ab");
    search.mark("ab", ANY);
    search.mark("ab", ANY);
    search.mark("cd", ANY);
    expect(marks.spans(asModel(model)).map((s) => s.start)).toEqual([0, 6, 3]);
    search.clearMarks();
    expect(marks.spans(asModel(model))).toEqual([]);
  });
  it("come back in the same tab after Settings, and not in another", () => {
    const { model, marks, search } = setup("ab ab");
    search.mark("ab", ANY);
    marks.keep("tab-1", asModel(model));
    const other = new FakeModel("ab ab");
    marks.putBack("tab-2", asModel(other));
    expect(marks.spans(asModel(other))).toEqual([]);
    const again = new FakeModel("ab ab");
    marks.putBack("tab-1", asModel(again));
    expect(marks.spans(asModel(again))).toEqual([{ start: 0, end: 2 }, { start: 3, end: 5 }]);
  });
  it("leaves out a mark past the end when the text got shorter", () => {
    const { model, marks, search } = setup("ab ab");
    search.mark("ab", ANY);
    marks.keep("tab-1", asModel(model));
    const shorter = new FakeModel("ab");
    marks.putBack("tab-1", asModel(shorter));
    expect(marks.spans(asModel(shorter))).toEqual([{ start: 0, end: 2 }]);
  });
});

describe("changes in the editor", () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it("are reported once after a burst, and not after the listener stopped", () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    const { model, editor, search } = setup("a");
    search.highlight("a", ANY);
    const listener = vi.fn();
    const stop = search.onChange(listener);
    model.text = "a a";
    editor.changed();
    editor.changed();
    vi.runAllTimers();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(search.position().total).toBe(2);
    editor.changed();
    stop();
    editor.changed();
    vi.runAllTimers();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
