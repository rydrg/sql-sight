import { describe, expect, it } from "vitest";
import { accessKeys, splitLabel } from "../../src/ui/logic/accessKeys";
import { searchText, selectedMatch, stepTo, textToFind } from "../../src/ui/logic/search";

describe("accessKeys", () => {
  it("uses the first letter, then the next words, then any letter, and none two times", () => {
    expect(accessKeys(["New tab", "Open…", "Save", "Save as…", "Save all", "Close tab", "Close all tabs"])).toEqual(["n", "o", "s", "a", "v", "c", "t"]);
    expect(accessKeys(["Undo", "Undo", "***", "U"])).toEqual(["u", "n", null, null]);
  });
  it("splits a label at its letter, at the start of a word where possible", () => {
    expect(splitLabel("Save as…", "a")).toEqual(["Save ", "a", "s…"]);
    expect(splitLabel("Save all", "v")).toEqual(["Sa", "v", "e all"]);
    expect(splitLabel("Undo", null)).toEqual(["Undo", "", ""]);
  });
});

describe("the next match", () => {
  const matches = [{ start: 0, end: 3 }, { start: 10, end: 13 }, { start: 20, end: 23 }];
  const at = (n: number, end = n) => ({ start: n, end });
  it("is after the cursor, and not the selected one", () => {
    expect(stepTo(matches, at(0), false, true)).toEqual({ kind: "found", index: 0 });
    expect(stepTo(matches, at(0, 3), false, true)).toEqual({ kind: "found", index: 1 });
    expect(stepTo(matches, at(10, 13), true, true)).toEqual({ kind: "found", index: 0 });
  });
  it("goes around only when that is on", () => {
    expect(stepTo(matches, at(20, 23), false, true)).toEqual({ kind: "found", index: 0 });
    expect(stepTo(matches, at(20, 23), false, false)).toEqual({ kind: "end" });
    expect(stepTo(matches, at(0, 3), true, true)).toEqual({ kind: "found", index: 2 });
    expect(stepTo(matches, at(0, 3), true, false)).toEqual({ kind: "start" });
    expect(stepTo([], at(0), false, true)).toEqual({ kind: "none" });
  });
  it("has a number only when it is selected", () => {
    expect(selectedMatch(matches, at(10, 13))).toBe(1);
    expect(selectedMatch(matches, at(10, 12))).toBeNull();
    expect([searchText.badge(0, 2), searchText.badge(null, 2)]).toEqual(["1 of 2", "2 found"]);
  });
});

describe("the texts of the card", () => {
  it("say what happened", () => {
    expect([searchText.count(2), searchText.count(1), searchText.count(0)]).toEqual(["Count: 2 occurrences found.", "Count: 1 occurrence found.", "No matches found."]);
    expect([searchText.replaced(4), searchText.marked(4)]).toEqual(["Replaced 4 occurrences.", "Marked 4 occurrences."]);
    expect([searchText.step({ kind: "end" }), searchText.step({ kind: "start" }), searchText.step({ kind: "none" }), searchText.step({ kind: "found", index: 0 })]).toEqual(["Reached end of document.", "Reached start of document.", "No matches found.", ""]);
  });
  it("take over a selection on one line only", () => {
    expect([textToFind("abc"), textToFind(""), textToFind("a\nb")]).toEqual(["abc", null, null]);
  });
});
