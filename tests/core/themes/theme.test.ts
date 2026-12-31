import { describe, expect, it } from "vitest";
import { BUILT_IN_THEMES, DEFAULT_THEME_ID, builtInTheme, isHex, pickTheme, readableOn, validateTheme } from "../../../src/core/themes/theme";

const good = BUILT_IN_THEMES[1] as (typeof BUILT_IN_THEMES)[number];
const fails = (over: Record<string, unknown>): string => {
  const r = validateTheme({ ...good, ...over });
  return r.ok ? "" : r.message;
};

describe("built-in themes", () => {
  it("are four, all valid, with the colours from the design", () => {
    expect(BUILT_IN_THEMES.map((t) => t.id)).toEqual(["splash", "light", "dark", "high-contrast"]);
    for (const t of BUILT_IN_THEMES) expect(validateTheme(t).ok).toBe(true);
    expect(builtInTheme("splash")?.chrome.titleBarBg).toBe("#27187E");
    expect(builtInTheme("light")?.fluentOverrides?.["colorBrandBackground"]).toBe("#0F6CBD");
    expect(builtInTheme("dark")?.chrome.titleBarBg).toBe("#1F1F1F");
    expect(builtInTheme("dark")?.fluentOverrides?.["colorNeutralBackground1"]).toBe("#141414");
    expect(builtInTheme("high-contrast")?.brandAccent).toBe("#1AEBFF");
    expect(builtInTheme("high-contrast")?.chrome.askAiBg).toBe("#FFFF00");
    expect(builtInTheme("high-contrast")?.monacoTheme).toBe("hc-black");
  });
});

describe("validateTheme", () => {
  it("refuses a bad colour anywhere", () => {
    expect(fails({ brandAccent: "blue" })).toContain("accent");
    expect(fails({ brandAccent: "#12345" })).toContain("accent");
    expect(fails({ chrome: { ...good.chrome, railBg: "red" } })).toContain("railBg");
    expect(fails({ fluentOverrides: { colorNeutralBackground1: "white" } })).toContain("colorNeutralBackground1");
    expect(fails({ fluentOverrides: { fontSizeBase300: "#FFFFFF" } })).toContain("fontSizeBase300");
  });
  it("refuses unknown fields, wrong versions, bases and ids", () => {
    expect(fails({ extra: 1 })).toContain("not known");
    expect(fails({ schemaVersion: 2 })).toContain("version");
    expect(fails({ base: "sepia" })).toContain("base");
    expect(fails({ monacoTheme: "x" })).toContain("editor theme");
    expect(fails({ id: "../evil" })).toContain("id");
    expect(fails({ id: "A" })).toContain("id");
    expect(fails({ name: "" })).toContain("name");
    expect(fails({ chrome: { titleBarBg: "#000000" } })).toContain("chrome");
    expect(validateTheme(null).ok).toBe(false);
    expect(validateTheme([]).ok).toBe(false);
  });
  it("accepts a theme without overrides", () => {
    const rest: Record<string, unknown> = { ...good };
    delete rest["fluentOverrides"];
    expect(validateTheme(rest).ok).toBe(true);
  });
});

describe("colours and choosing", () => {
  it("checks hex and picks a readable text colour", () => {
    expect(isHex("#1A2B3C")).toBe(true);
    expect(isHex("#1A2B3")).toBe(false);
    expect(readableOn("#FFFF00")).toBe("#000000");
    expect(readableOn("#1F1F1F")).toBe("#FFFFFF");
    // A mid blue reads better with black text (7.5:1) than white (2.8:1).
    expect(readableOn("#479EF5")).toBe("#000000");
    expect(readableOn("#B8461F")).toBe("#FFFFFF");
    expect(readableOn("nope")).toBe("#FFFFFF");
  });
  it("falls back to Splash, the default, for an unknown id", () => {
    expect(DEFAULT_THEME_ID).toBe("splash");
    expect(builtInTheme("splash")?.name).toBe("Splash");
    expect(pickTheme("gone", []).id).toBe("splash");
    expect(pickTheme("system", []).id).toBe("splash");
    expect(pickTheme("light", []).id).toBe("light");
    const mine = { ...good, id: "mine", name: "Mine" };
    expect(pickTheme("mine", [mine]).id).toBe("mine");
  });
});
