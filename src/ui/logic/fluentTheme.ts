import { teamsHighContrastTheme, webDarkTheme, webLightTheme } from "@fluentui/react-components";
import type { Theme } from "@fluentui/react-components";
import type { ThemeBase, ThemeFile } from "../../core/themes/theme";

const BASES: Readonly<Record<ThemeBase, Theme>> = {
  light: webLightTheme,
  dark: webDarkTheme,
  "high-contrast": teamsHighContrastTheme,
};

/** The Fluent theme for a theme file: the base theme with the file's overrides and accent laid over it. */
export function fluentThemeFor(theme: ThemeFile): Theme {
  const accent: Partial<Theme> = {
    colorBrandForeground1: theme.brandAccent,
    colorBrandForegroundLink: theme.brandAccent,
    colorCompoundBrandStroke: theme.brandAccent,
    colorBrandStroke1: theme.brandAccent,
  };
  return { ...BASES[theme.base], ...accent, ...(theme.fluentOverrides ?? {}) };
}
