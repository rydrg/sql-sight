import { describe, expect, it } from "vitest";
import { APP_COLOURS, BUILT_IN_THEMES, DEFAULT_THEME_ID, EDITOR_COLOURS, THEME_ID, builtInTheme, darken, extendTheme, isHex, pickTheme, readableOn } from "../../../src/core/themes/theme";
import type { Theme } from "../../../src/core/themes/theme";

const light = builtInTheme("light") as Theme;

describe("built-in themes", () => {
  it("are listed in order, the standard ones first", () => {
    expect(BUILT_IN_THEMES.map((t) => t.id)).toEqual(["light", "dark", "high-contrast", "argon", "bromine", "iodine", "krypton", "sodium"]);
  });
  it("have every color, as six-digit hex", () => {
    for (const t of BUILT_IN_THEMES) {
      expect(THEME_ID.test(t.id)).toBe(true);
      expect(Object.keys(t.colors).sort()).toEqual(APP_COLOURS.map((c) => c.name).sort());
      expect(Object.keys(t.editor).sort()).toEqual(EDITOR_COLOURS.map((c) => c.name).sort());
      for (const value of [...Object.values(t.colors), ...Object.values(t.editor)]) expect(isHex(value)).toBe(true);
    }
  });
  it("have the approved run buttons", () => {
    expect(builtInTheme("argon")?.colors.primaryButton).toBe("#27187E");
    expect(builtInTheme("bromine")?.colors.primaryButton).toBe("#73463A");
    expect(builtInTheme("iodine")?.colors.primaryButton).toBe("#0F6E67");
    expect(builtInTheme("sodium")?.colors.primaryButtonText).toBe("#1E1206");
  });
});

describe("extendTheme", () => {
  it("keeps every color that is not replaced", () => {
    const mine = extendTheme(light, "mine", "Mine", { border: "#112233" }, { keyword: "#445566" });
    expect(mine.colors).toEqual({ ...light.colors, border: "#112233" });
    expect(mine.editor).toEqual({ ...light.editor, keyword: "#445566" });
    expect(mine.base).toBe("light");
  });
  it("gives a new button color its own hover, pressed and text colors", () => {
    const mine = extendTheme(light, "mine", "Mine", { primaryButton: "#FFFF00", askAiButton: "#FFFF00" }, {});
    expect(mine.colors.primaryButtonHover).toBe(darken("#FFFF00", 0.12));
    expect(mine.colors.primaryButtonPressed).toBe(darken("#FFFF00", 0.24));
    expect(mine.colors.primaryButtonText).toBe("#000000");
    expect(mine.colors.askAiButtonText).toBe("#000000");
  });
  it("keeps a hidden frame line hidden on a new side bar color", () => {
    expect(extendTheme(light, "mine", "Mine", { sideBar: "#112233" }, {}).colors.frameLine).toBe("#112233");
    const argon = builtInTheme("argon") as Theme;
    expect(extendTheme(argon, "mine", "Mine", { sideBar: "#112233" }, {}).colors.frameLine).toBe(argon.colors.frameLine);
  });
  it("lets a theme set those colors itself", () => {
    const mine = extendTheme(light, "mine", "Mine", { primaryButton: "#FFFF00", primaryButtonHover: "#000001" }, {});
    expect(mine.colors.primaryButtonHover).toBe("#000001");
  });
});

describe("colors and choosing", () => {
  it("checks hex, darkens, and picks a readable text color", () => {
    expect(isHex("#1A2B3C")).toBe(true);
    expect(isHex("#1A2B3")).toBe(false);
    expect(darken("#FFFFFF", 0)).toBe("#FFFFFF");
    expect(darken("#FFFFFF", 1)).toBe("#000000");
    expect(readableOn("#FFFF00")).toBe("#000000");
    expect(readableOn("#1F1F1F")).toBe("#FFFFFF");
    // A mid blue reads better with black text (7.5:1) than white (2.8:1).
    expect(readableOn("#479EF5")).toBe("#000000");
    expect(readableOn("#B8461F")).toBe("#FFFFFF");
    expect(readableOn("nope")).toBe("#FFFFFF");
  });
  it("falls back to Light, the default, for an unknown id", () => {
    expect(DEFAULT_THEME_ID).toBe("light");
    expect(pickTheme("gone", []).id).toBe("light");
    expect(pickTheme("splash", []).id).toBe("light");
    expect(pickTheme("argon", []).id).toBe("argon");
    const mine = extendTheme(light, "mine", "Mine", {}, {});
    expect(pickTheme("mine", [mine]).id).toBe("mine");
  });
});
