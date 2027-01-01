import { contrastRatio } from "../../core/themes/contrast";
import { readableOn } from "../../core/themes/theme";
import type { Theme, ThemeBase } from "../../core/themes/theme";

/** Colors no theme can change, so that DEV, TEST and PROD always look the same. */
interface Status {
  readonly devBg: string;
  readonly devText: string;
  readonly testBg: string;
  readonly testText: string;
  readonly prodBg: string;
  readonly prodText: string;
  readonly prod: string;
  /** The edge of a field: 3:1 on the page and on cards. */
  readonly inputBorder: string;
}

const STATUS: Readonly<Record<ThemeBase, Status>> = {
  light: { devBg: "#dff3e6", devText: "#14693a", testBg: "#fdf0cc", testText: "#7a5600", prodBg: "#fde0de", prodText: "#a01912", prod: "#b81f15", inputBorder: "#7a7a7a" },
  dark: { devBg: "#163826", devText: "#7fdc9f", testBg: "#3d3010", testText: "#f0c75a", prodBg: "#46201e", prodText: "#ff9b94", prod: "#e0463b", inputBorder: "#8a8a8a" },
  "high-contrast": { devBg: "#000000", devText: "#3ff23f", testBg: "#000000", testText: "#ffff00", prodBg: "#000000", prodText: "#ff7b7b", prod: "#ff3b3b", inputBorder: "#ffffff" },
};

/** The line between sidebars and the page: the opposite tone of the theme. */
const DIVIDER: Readonly<Record<ThemeBase, string>> = { light: "#8a8a8a", dark: "#8a8a8a", "high-contrast": "#ffffff" };

/** The CSS variables the page is drawn with. */
export function themeVariables(theme: Theme): Record<string, string> {
  const c = theme.colors;
  const status = STATUS[theme.base];
  return {
    "--bg": c.pageBackground,
    "--surface": c.panelBackground,
    "--surface-2": c.barBackground,
    "--border": c.border,
    "--text": c.text,
    "--muted": c.mutedText,
    "--input-border": status.inputBorder,
    // Delete commands and error texts.
    "--danger": status.prodText,
    "--divider": DIVIDER[theme.base],
    "--accent": c.accent,
    "--accent-text": readableOn(c.accent),
    "--focus": c.accent,
    "--primary": c.primaryButton,
    "--primary-hover": c.primaryButtonHover,
    "--primary-pressed": c.primaryButtonPressed,
    "--primary-fg": c.primaryButtonText,
    "--topbar": c.titleBar,
    "--topbar-text": c.titleBarText,
    "--topbar-line": c.titleBarLine,
    "--rail": c.sideBar,
    // A line in the color of the side bar is no line, around messages too.
    "--frame-line": c.frameLine.toUpperCase() === c.sideBar.toUpperCase() ? "transparent" : c.frameLine,
    "--rail-fg": readableOn(c.sideBar),
    "--claude": c.askAiButton,
    "--ask-fg": c.askAiButtonText,
    "--dev-bg": status.devBg,
    "--dev-text": status.devText,
    "--test-bg": status.testBg,
    "--test-text": status.testText,
    "--prod-bg": status.prodBg,
    "--prod-text": status.prodText,
    "--prod": status.prod,
    "--prod-fg": readableOn(status.prod),
  };
}

/** Texts of a theme that are difficult to read. A theme file can have any colors, so this is said and not refused. */
export function weakColors(theme: Theme): readonly string[] {
  const c = theme.colors;
  const e = theme.editor;
  const status = STATUS[theme.base];
  const pairs: readonly (readonly [string, readonly string[], string])[] = [
    [c.text, [c.pageBackground, c.panelBackground, c.barBackground], "text"],
    [c.mutedText, [c.pageBackground, c.panelBackground, c.barBackground], "less important text"],
    [c.accent, [c.panelBackground], "links"],
    [c.primaryButtonText, [c.primaryButton, c.primaryButtonHover], "main buttons"],
    [c.titleBarText, [c.titleBar], "title bar"],
    [c.askAiButtonText, [c.askAiButton], "Ask AI button"],
    [status.prodText, [c.panelBackground, c.barBackground], "error messages"],
    ...(["text", "keyword", "function", "string", "number", "comment", "operator"] as const).map((name) => [e[name], [e.background], `editor ${name}`] as const),
  ];
  return pairs.filter(([front, backs]) => backs.some((back) => contrastRatio(front, back) < 4.5)).map(([, , name]) => name);
}
