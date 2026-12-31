import { describe, expect, it } from "vitest";
import { nextRegion } from "../../src/ui/logic/regions";

describe("nextRegion", () => {
  const code = ["editor", "status", "panel", "results", "commands"] as const;
  it("goes through the areas in screen order and starts again", () => {
    expect(nextRegion(code, "panel", false)).toBe("commands");
    expect(nextRegion(code, "editor", false)).toBe("results");
    expect(nextRegion(code, "status", false)).toBe("panel");
    expect(nextRegion(code, "panel", true)).toBe("status");
  });
  it("starts at an end when the focus is in no area, or in one that is gone", () => {
    expect(nextRegion(code, null, false)).toBe("panel");
    expect(nextRegion(code, null, true)).toBe("status");
    expect(nextRegion(["page", "status"], "editor", false)).toBe("page");
  });
  it("has nowhere to go without areas", () => {
    expect(nextRegion([], "editor", false)).toBeNull();
  });
});
