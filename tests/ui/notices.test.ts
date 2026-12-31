import { describe, expect, it } from "vitest";
import { addNotice, leftoverText, removeNotice } from "../../src/ui/logic/notices";

describe("notices", () => {
  it("keep every different problem until it is closed, and show the same one once", () => {
    const two = addNotice(addNotice(addNotice([], "a"), "b"), "a");
    expect(two).toEqual(["a", "b"]);
    expect(removeNotice(two, "a")).toEqual(["b"]);
    expect(removeNotice(two, "never shown")).toEqual(two);
  });
  it("say how many copies were found", () => {
    expect(leftoverText(1)).toBe("SQL Sight found unsaved text that is not in an open tab.");
    expect(leftoverText(3)).toContain("3 copies");
  });
});
