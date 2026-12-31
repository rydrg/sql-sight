import { describe, expect, it } from "vitest";
import { BUILT_IN_THEMES } from "../../src/core/themes/theme";
import { themeVariables } from "../../src/ui/logic/themeCss";

const dark = BUILT_IN_THEMES[2] as (typeof BUILT_IN_THEMES)[number];

describe("themeVariables", () => {
  it("draws from the tokens and the chrome colours", () => {
    const v = themeVariables({ colorNeutralBackground1: "#141414", colorNeutralBackground3: "#292929", colorNeutralStroke2: "#3D3D3D", colorBrandBackground: "#115EA3" }, dark);
    expect(v["--surface"]).toBe("#141414");
    expect(v["--surface-2"]).toBe("#292929");
    expect(v["--border"]).toBe("#3D3D3D");
    expect(v["--primary"]).toBe("#115EA3");
    expect(v["--accent"]).toBe("#479EF5");
    expect(v["--topbar"]).toBe("#1F1F1F");
    expect(v["--rail-fg"]).toBe("#FFFFFF");
  });
  it("uses an opposite-tone divider for each base", () => {
    expect(themeVariables({}, BUILT_IN_THEMES[1] as (typeof BUILT_IN_THEMES)[number])["--divider"]).toBe("#8a8a8a");
    expect(themeVariables({}, dark)["--divider"]).toBe("#8a8a8a");
    expect(themeVariables({}, BUILT_IN_THEMES[3] as (typeof BUILT_IN_THEMES)[number])["--divider"]).toBe("#ffffff");
  });
  it("falls back when a token is missing", () => {
    const v = themeVariables({}, dark);
    expect(v["--surface"]).toBe("#ffffff");
    expect(v["--primary"]).toBe("#479EF5");
  });
});
