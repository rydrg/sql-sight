import { describe, expect, it } from "vitest";
import { placeWindow, readWindowState } from "../../../src/core/window/bounds";

describe("the place of the window", () => {
  const screens = [{ x: 0, y: 0, width: 1920, height: 1040 }];
  const saved = { x: 100, y: 50, width: 1400, height: 900, maximized: false };
  it("is kept while it is on a screen, also on a second one", () => {
    expect(placeWindow(saved, screens)).toEqual({ x: 100, y: 50, width: 1400, height: 900 });
    expect(placeWindow({ ...saved, x: 2000 }, [...screens, { x: 1920, y: 0, width: 1920, height: 1040 }])).toMatchObject({ x: 2000 });
  });
  it("is the default when the screen is gone, and never too small", () => {
    expect(placeWindow({ ...saved, x: 2000 }, screens)).toBeNull();
    expect(placeWindow({ ...saved, y: 1040 }, screens)).toBeNull();
    expect(placeWindow(null, screens)).toBeNull();
    expect(placeWindow({ ...saved, width: 10, height: 10 }, screens)).toMatchObject({ width: 900, height: 600 });
  });
  it("is not read from a damaged file", () => {
    expect(readWindowState(saved)).toEqual(saved);
    for (const bad of [null, "x", {}, { ...saved, x: "1" }, { ...saved, width: 0 }, { ...saved, y: 1.5 }, { ...saved, x: 1e9 }, { ...saved, maximized: 1 }]) expect(readWindowState(bad)).toBeNull();
  });
});
