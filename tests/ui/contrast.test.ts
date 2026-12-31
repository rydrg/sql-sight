import { describe, expect, it } from "vitest";
import { BUILT_IN_THEMES } from "../../src/core/themes/theme";
import { fluentThemeFor } from "../../src/ui/logic/fluentTheme";
import { contrastRatio as ratio } from "../../src/core/themes/contrast";
import { themeVariables, weakColors } from "../../src/ui/logic/themeCss";


/** Pairs the app really draws: [text colour variable, background variable, what it is]. */
const TEXT_PAIRS: readonly (readonly [string, string, string])[] = [
  ["--text", "--bg", "body text on the page"],
  ["--text", "--surface", "text on cards and the editor area"],
  ["--text", "--surface-2", "text on bars and hovered rows"],
  ["--muted", "--bg", "helper text on the page"],
  ["--muted", "--surface", "helper text on cards"],
  ["--muted", "--surface-2", "helper text on bars"],
  ["--accent", "--surface", "links and active section names"],
  ["--accent-text", "--accent", "text on accent fills"],
  ["--primary-fg", "--primary", "primary button text"],
  ["--topbar-text", "--topbar", "title bar and menus"],
  ["--rail-fg", "--rail", "rail icons"],
  ["--ask-fg", "--claude", "Ask AI button"],
  ["--danger", "--surface", "Delete commands and errors"],
  ["--danger", "--surface-2", "Delete commands under the pointer"],
  ["--dev-text", "--dev-bg", "DEV badge"],
  ["--test-text", "--test-bg", "TEST badge"],
  ["--prod-text", "--prod-bg", "PROD badge"],
];
/** Things that must be seen but are not text: focus ring, the Prod edge. At least 3:1 (WCAG 1.4.11). */
const SHAPE_PAIRS: readonly (readonly [string, string, string])[] = [
  ["--focus", "--surface", "focus ring on cards"],
  ["--focus", "--bg", "focus ring on the page"],
  ["--focus", "--surface-2", "focus ring on bars"],
  ["--focus", "--rail", "focus ring on the side rail"],
  ["--topbar-text", "--topbar", "focus ring on the title bar (drawn in the bar text colour)"],
  ["--prod", "--surface", "Prod edge and Run button on the page"],
  ["--divider", "--surface", "dividers"],
  ["--input-border", "--surface", "the edge of fields on cards"],
  ["--input-border", "--bg", "the edge of fields on the page"],
  ["--input-border", "--surface-2", "the edge of fields on bars"],
];

for (const theme of BUILT_IN_THEMES) {
  const vars = themeVariables(fluentThemeFor(theme), theme);
  describe(`contrast: ${theme.name}`, () => {
    it.each(TEXT_PAIRS)("%s on %s (%s) is at least 4.5:1", (fg, bg) => {
      expect(ratio(vars[fg] ?? "", vars[bg] ?? "")).toBeGreaterThanOrEqual(4.5);
    });
    it.each(SHAPE_PAIRS)("%s on %s (%s) is at least 3:1", (fg, bg) => {
      expect(ratio(vars[fg] ?? "", vars[bg] ?? "")).toBeGreaterThanOrEqual(3);
    });
    it("draws the text on the Prod Run button at least 4.5:1", () => {
      expect(ratio(vars["--prod-fg"] ?? "", vars["--prod"] ?? "")).toBeGreaterThanOrEqual(4.5);
    });
  });
}

describe("contrast helper", () => {
  it("matches known values", () => {
    expect(ratio("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(ratio("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
    expect(ratio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
  });
});

describe("weakColors", () => {
  it("finds nothing in the built-in themes", () => {
    for (const theme of BUILT_IN_THEMES) expect(weakColors(fluentThemeFor(theme), theme)).toEqual([]);
  });
  it("names what is difficult to read in a custom theme", () => {
    const base = BUILT_IN_THEMES.find((t) => t.id === "light");
    if (base === undefined) throw new Error("no light theme");
    const pale = { ...base, id: "pale", brandAccent: "#CCCCCC", chrome: { ...base.chrome, titleBarFg: "#EEEEEE" } };
    expect(weakColors(fluentThemeFor(pale), pale)).toEqual(["links", "title bar"]);
  });
});
