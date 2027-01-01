import { describe, expect, it } from "vitest";
import { accessKeys, splitLabel } from "../../src/ui/logic/accessKeys";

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
