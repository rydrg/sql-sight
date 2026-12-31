import { describe, expect, it } from "vitest";
import { itemForKey, tabForKey } from "../../src/ui/logic/listKeys";
import { progressAnnouncement } from "../../src/ui/logic/toasts";

describe("arrow keys", () => {
  it("go around in tabs", () => {
    expect([tabForKey("ArrowRight", 2, 3), tabForKey("ArrowLeft", 0, 3), tabForKey("Home", 2, 3), tabForKey("End", 0, 3)]).toEqual([0, 2, 0, 2]);
    expect(tabForKey("ArrowDown", 0, 3)).toBeNull();
    expect(tabForKey("ArrowRight", 0, 0)).toBeNull();
  });
  it("stop at the ends of a list", () => {
    expect([itemForKey("ArrowDown", 2, 3), itemForKey("ArrowUp", 0, 3), itemForKey("ArrowDown", 0, 3), itemForKey("End", 0, 3), itemForKey("Home", 2, 3)]).toEqual([2, 0, 1, 2, 0]);
    expect(itemForKey("a", 0, 3)).toBeNull();
    expect(itemForKey("End", 0, 0)).toBeNull();
  });
});

describe("messages", () => {
  it("announce each quarter of a long task", () => {
    expect([0, 24, 25, 49, 50, 99, 100, 120].map((n) => progressAnnouncement(n, 100))).toEqual(["", "", "25% done", "25% done", "50% done", "75% done", "100% done", "100% done"]);
    expect(progressAnnouncement(5, 0)).toBe("");
  });
});
