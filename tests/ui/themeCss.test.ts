import { describe, expect, it } from "vitest";
import { builtInTheme } from "../../src/core/themes/theme";
import type { Theme } from "../../src/core/themes/theme";
import { editorThemeData } from "../../src/ui/logic/editorTheme";
import { themeVariables } from "../../src/ui/logic/themeCss";

const light = builtInTheme("light") as Theme;
const dark = builtInTheme("dark") as Theme;
const highContrast = builtInTheme("high-contrast") as Theme;

describe("themeVariables", () => {
  it("draws from the theme's colors", () => {
    const v = themeVariables(dark);
    expect(v["--surface"]).toBe("#141414");
    expect(v["--surface-2"]).toBe("#292929");
    expect(v["--primary"]).toBe("#115EA3");
    expect(v["--primary-hover"]).toBe("#0F6CBD");
    expect(v["--accent"]).toBe("#4DA6FF");
    expect(v["--topbar-line"]).toBe("#115EA3");
    expect(v["--rail-fg"]).toBe("#FFFFFF");
  });
  it("draws no frame line for Light and Dark, and one for the others", () => {
    expect(themeVariables(light)["--frame-line"]).toBe("transparent");
    expect(themeVariables(dark)["--frame-line"]).toBe("transparent");
    for (const id of ["high-contrast", "argon", "bromine", "iodine", "krypton", "sodium"]) expect(themeVariables(builtInTheme(id) as Theme)["--frame-line"]).toMatch(/^#/);
  });
  it("keeps the Prod color the same for every theme of a base", () => {
    expect(themeVariables(builtInTheme("argon") as Theme)["--prod"]).toBe(themeVariables(light)["--prod"]);
    expect(themeVariables(builtInTheme("sodium") as Theme)["--prod"]).toBe(themeVariables(dark)["--prod"]);
  });
  it("uses an opposite-tone divider for each base", () => {
    expect(themeVariables(light)["--divider"]).toBe("#8a8a8a");
    expect(themeVariables(highContrast)["--divider"]).toBe("#ffffff");
  });
});

describe("editorThemeData", () => {
  it("colors the SQL tokens under both of their names", () => {
    const data = editorThemeData(dark);
    expect(data.base).toBe("vs-dark");
    for (const token of ["keyword", "keyword.sql", "predefined.sql", "string.sql", "comment"]) expect(data.rules.map((r) => r.token)).toContain(token);
    expect(data.rules.find((r) => r.token === "keyword.sql")?.foreground).toBe("569CD6");
    expect(data.colors["editor.background"]).toBe("#141414");
    expect(editorThemeData(highContrast).base).toBe("hc-black");
  });
});
