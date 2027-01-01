import { teamsHighContrastTheme, webDarkTheme, webLightTheme } from "@fluentui/react-theme";
import type { Theme as FluentTheme } from "@fluentui/react-theme";
import type { Theme, ThemeBase } from "../../core/themes/theme";

const BASES: Readonly<Record<ThemeBase, FluentTheme>> = {
  light: webLightTheme,
  dark: webDarkTheme,
  "high-contrast": teamsHighContrastTheme,
};

/** The Fluent theme for a theme: the base Fluent theme with the theme's colors laid over it. */
export function fluentThemeFor(theme: Theme): FluentTheme {
  const c = theme.colors;
  return {
    ...BASES[theme.base],
    colorNeutralBackground1: c.panelBackground,
    colorNeutralBackground2: c.pageBackground,
    colorNeutralBackground3: c.barBackground,
    colorNeutralStroke2: c.border,
    colorNeutralForeground1: c.text,
    colorNeutralForeground3: c.mutedText,
    colorBrandBackground: c.primaryButton,
    colorBrandBackgroundHover: c.primaryButtonHover,
    colorBrandBackgroundPressed: c.primaryButtonPressed,
    colorNeutralForegroundOnBrand: c.primaryButtonText,
    colorBrandForeground1: c.accent,
    colorBrandForegroundLink: c.accent,
    colorBrandForegroundLinkHover: c.accent,
    colorCompoundBrandStroke: c.accent,
    colorBrandStroke1: c.accent,
  };
}
