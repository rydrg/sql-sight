import { describe, expect, it } from "vitest";
import { BUILT_IN_THEMES, builtInTheme, extendTheme } from "../../src/core/themes/theme";
import type { Theme } from "../../src/core/themes/theme";
import { fluentThemeFor } from "../../src/ui/logic/fluentTheme";

describe("fluentThemeFor", () => {
  it.each(BUILT_IN_THEMES.map((t) => [t.name, t] as const))("draws menus, dialogs and buttons in the colors of %s", (_name, theme) => {
    const fluent = fluentThemeFor(theme);
    expect(fluent.colorNeutralBackground1).toBe(theme.colors.panelBackground);
    expect(fluent.colorNeutralForeground1).toBe(theme.colors.text);
    expect(fluent.colorBrandBackground).toBe(theme.colors.primaryButton);
    expect(fluent.colorBrandBackgroundHover).toBe(theme.colors.primaryButtonHover);
    expect(fluent.colorBrandBackgroundPressed).toBe(theme.colors.primaryButtonPressed);
    expect(fluent.colorNeutralForegroundOnBrand).toBe(theme.colors.primaryButtonText);
    expect(fluent.colorCompoundBrandStroke).toBe(theme.colors.accent);
  });
  it("keeps the other Fluent colors of the base, which differ for each base", () => {
    const disabled = (id: string): string => fluentThemeFor(builtInTheme(id) as Theme).colorNeutralForegroundDisabled;
    expect(new Set(["light", "dark", "high-contrast"].map(disabled)).size).toBe(3);
    expect(disabled("argon")).toBe(disabled("light"));
    expect(disabled("sodium")).toBe(disabled("dark"));
  });
  it("follows a custom theme", () => {
    const mine = extendTheme(builtInTheme("dark") as Theme, "mine", "Mine", { accent: "#123456" }, {});
    expect(fluentThemeFor(mine).colorBrandForegroundLink).toBe("#123456");
  });
});
