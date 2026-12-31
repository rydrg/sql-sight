import { contrastRatio } from "../../core/themes/contrast";
import { readableOn } from "../../core/themes/theme";
import type { ThemeBase, ThemeFile } from "../../core/themes/theme";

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

/**
 * The CSS variables the page is drawn with, from the merged Fluent colour tokens and the theme's own
 * chrome colours. Tokens that are missing fall back to a plain value, so a partial theme still draws.
 */
export function themeVariables(tokens: Readonly<Record<string, unknown>>, theme: ThemeFile): Record<string, string> {
  const token = (name: string, fallback: string): string => {
    const value = tokens[name];
    return typeof value === "string" ? value : fallback;
  };
  const status = STATUS[theme.base];
  const primary = token("colorBrandBackground", theme.brandAccent);
  return {
    "--bg": token("colorNeutralBackground2", "#fafafa"),
    "--surface": token("colorNeutralBackground1", "#ffffff"),
    "--surface-2": token("colorNeutralBackground3", "#f5f5f5"),
    "--border": token("colorNeutralStroke2", "#e0e0e0"),
    "--text": token("colorNeutralForeground1", "#242424"),
    "--muted": token("colorNeutralForeground3", "#616161"),
    "--input-border": status.inputBorder,
    // Delete commands and error texts.
    "--danger": status.prodText,
    "--divider": DIVIDER[theme.base],
    "--accent": theme.brandAccent,
    "--accent-text": readableOn(theme.brandAccent),
    "--focus": theme.brandAccent,
    "--primary": primary,
    "--primary-fg": token("colorNeutralForegroundOnBrand", readableOn(primary)),
    "--topbar": theme.chrome.titleBarBg,
    "--topbar-text": theme.chrome.titleBarFg,
    "--rail": theme.chrome.railBg,
    "--rail-fg": readableOn(theme.chrome.railBg),
    "--claude": theme.chrome.askAiBg,
    "--ask-fg": theme.chrome.askAiFg,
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
export function weakColors(tokens: Readonly<Record<string, unknown>>, theme: ThemeFile): readonly string[] {
  const colors = themeVariables(tokens, theme);
  const pairs: readonly (readonly [string, string, string])[] = [
    ["--text", "--surface", "text"],
    ["--muted", "--surface", "less important text"],
    ["--accent", "--surface", "links"],
    ["--primary-fg", "--primary", "main buttons"],
    ["--topbar-text", "--topbar", "title bar"],
    ["--ask-fg", "--claude", "Ask AI button"],
  ];
  return pairs.filter(([front, back]) => contrastRatio(colors[front] ?? "", colors[back] ?? "") < 4.5).map(([, , name]) => name);
}
