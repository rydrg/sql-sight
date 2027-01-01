/**
 * Themes: the built-in looks, and what any theme holds once it is read. Pure rules.
 * A theme file (themeFile.ts) starts from a built-in theme and replaces some of its colors.
 * Every color is a six-digit hex value.
 */

import { contrastRatio } from "./contrast";

export type ThemeBase = "light" | "dark" | "high-contrast";

/** The colors of the app around the editor, by the names used in a theme file. */
export const APP_COLOURS = [
  { name: "titleBar", describes: "The strip at the top of the window." },
  { name: "titleBarText", describes: "Menu names and window buttons on the title bar." },
  { name: "titleBarLine", describes: "The line under the title bar." },
  { name: "sideBar", describes: "The narrow strip of icons at the left." },
  { name: "frameLine", describes: "The line beside the side bar and around messages. The sideBar color hides it." },
  { name: "pageBackground", describes: "The background behind the panels." },
  { name: "panelBackground", describes: "Panels, dialogs, lists and the results grid." },
  { name: "barBackground", describes: "Toolbars and the status bar at the bottom." },
  { name: "border", describes: "Thin lines around and between areas." },
  { name: "text", describes: "Normal text." },
  { name: "mutedText", describes: "Less important text, such as hints and the status bar." },
  { name: "accent", describes: "Links, focus rings, selected tabs and other highlights." },
  { name: "primaryButton", describes: "Main buttons, such as Run." },
  { name: "primaryButtonHover", describes: "A main button while the mouse is over it." },
  { name: "primaryButtonPressed", describes: "A main button while it is pressed." },
  { name: "primaryButtonText", describes: "Text on a main button." },
  { name: "askAiButton", describes: "The Ask AI button." },
  { name: "askAiButtonText", describes: "Text on the Ask AI button." },
] as const;

/** The colors of the SQL editor. */
export const EDITOR_COLOURS = [
  { name: "background", describes: "Behind the SQL text." },
  { name: "text", describes: "Names and punctuation." },
  { name: "keyword", describes: "Words such as select and from." },
  { name: "function", describes: "Built-in functions, such as trunc and sysdate." },
  { name: "string", describes: "Text in quotes." },
  { name: "number", describes: "Numbers." },
  { name: "comment", describes: "Comments." },
  { name: "operator", describes: "Signs such as =, <= and +." },
  { name: "selection", describes: "Behind selected text." },
  { name: "currentLine", describes: "Behind the line with the cursor." },
  { name: "lineNumber", describes: "Line numbers." },
  { name: "activeLineNumber", describes: "The number of the line with the cursor." },
] as const;

export type AppColourName = (typeof APP_COLOURS)[number]["name"];
export type EditorColourName = (typeof EDITOR_COLOURS)[number]["name"];
export type AppColours = Readonly<Record<AppColourName, string>>;
export type EditorColours = Readonly<Record<EditorColourName, string>>;

export interface Theme {
  readonly id: string;
  readonly name: string;
  /** Light, dark or high contrast. It sets the colors a theme cannot change, such as the DEV, TEST and PROD badges. */
  readonly base: ThemeBase;
  readonly colors: AppColours;
  readonly editor: EditorColours;
}

export const THEME_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const HEX = /^#[0-9a-fA-F]{6}$/;
export const DEFAULT_THEME_ID = "light";

export const isHex = (value: unknown): value is string => typeof value === "string" && HEX.test(value);

/** Black or white, whichever has the higher contrast ratio on the color. */
export function readableOn(hex: string): "#FFFFFF" | "#000000" {
  if (!isHex(hex)) return "#FFFFFF";
  return contrastRatio(hex, "#000000") > contrastRatio(hex, "#FFFFFF") ? "#000000" : "#FFFFFF";
}

/** A color mixed with black; 0 leaves it, 1 is black. */
export function darken(hex: string, amount: number): string {
  const channel = (start: number): string => Math.round(parseInt(hex.slice(start, start + 2), 16) * (1 - amount)).toString(16).padStart(2, "0");
  return `#${channel(1)}${channel(3)}${channel(5)}`.toUpperCase();
}

type Colours<K extends string> = readonly [Readonly<Partial<Record<K, string>>>, Readonly<Record<K, string>>];

/** `over` laid on `under`. */
const laid = <K extends string>(...[over, under]: Colours<K>): Readonly<Record<K, string>> => ({ ...under, ...over });

/**
 * A theme made from another by replacing colors. Colors that belong to a button follow the button:
 * a new button color without its hover, pressed or text color gets ones that fit it.
 */
export function extendTheme(base: Theme, id: string, name: string, colors: Partial<AppColours>, editor: Partial<EditorColours>): Theme {
  const button = colors.primaryButton;
  const ask = colors.askAiButton;
  const follow: Partial<Record<AppColourName, string>> = {
    ...(button === undefined ? {} : { primaryButtonHover: darken(button, 0.12), primaryButtonPressed: darken(button, 0.24), primaryButtonText: readableOn(button) }),
    ...(ask === undefined ? {} : { askAiButtonText: readableOn(ask) }),
  };
  // A hidden line stays hidden on a new side bar color.
  if (colors.sideBar !== undefined && base.colors.frameLine === base.colors.sideBar) follow.frameLine = colors.sideBar;
  return { id, name, base: base.base, colors: laid({ ...follow, ...colors }, base.colors), editor: laid(editor, base.editor) };
}

const LIGHT: Theme = {
  id: "light",
  name: "Light",
  base: "light",
  colors: {
    titleBar: "#F3F3F3", titleBarText: "#1F1F1F", titleBarLine: "#0F6CBD", sideBar: "#F5F5F5", frameLine: "#F5F5F5",
    pageBackground: "#FAFAFA", panelBackground: "#FFFFFF", barBackground: "#F5F5F5", border: "#E0E0E0",
    text: "#1F1F1F", mutedText: "#616161", accent: "#0F6CBD",
    primaryButton: "#0F6CBD", primaryButtonHover: "#115EA3", primaryButtonPressed: "#0C3B5E", primaryButtonText: "#FFFFFF",
    askAiButton: "#B34014", askAiButtonText: "#FFFFFF",
  },
  editor: {
    background: "#FFFFFF", text: "#000000", keyword: "#0000FF", function: "#795E26", string: "#A31515", number: "#098658",
    comment: "#008000", operator: "#5F6B7A", selection: "#DCEBFA", currentLine: "#F5F9FD", lineNumber: "#237893", activeLineNumber: "#0B216F",
  },
};

const DARK: Theme = {
  id: "dark",
  name: "Dark",
  base: "dark",
  colors: {
    titleBar: "#1F1F1F", titleBarText: "#FFFFFF", titleBarLine: "#115EA3", sideBar: "#1B1B1B", frameLine: "#1B1B1B",
    pageBackground: "#1F1F1F", panelBackground: "#141414", barBackground: "#292929", border: "#333333",
    text: "#F3F3F3", mutedText: "#9E9E9E", accent: "#4DA6FF",
    primaryButton: "#115EA3", primaryButtonHover: "#0F6CBD", primaryButtonPressed: "#0C3B5E", primaryButtonText: "#FFFFFF",
    askAiButton: "#B34014", askAiButtonText: "#FFFFFF",
  },
  editor: {
    background: "#141414", text: "#D4D4D4", keyword: "#569CD6", function: "#DCDCAA", string: "#CE9178", number: "#B5CEA8",
    comment: "#6A9955", operator: "#D4D4D4", selection: "#264F78", currentLine: "#1E1E1E", lineNumber: "#858585", activeLineNumber: "#C6C6C6",
  },
};

const HIGH_CONTRAST: Theme = {
  id: "high-contrast",
  name: "High Contrast",
  base: "high-contrast",
  colors: {
    titleBar: "#000000", titleBarText: "#FFFFFF", titleBarLine: "#FFFFFF", sideBar: "#000000", frameLine: "#FFFFFF",
    pageBackground: "#000000", panelBackground: "#000000", barBackground: "#000000", border: "#FFFFFF",
    text: "#FFFFFF", mutedText: "#FFFFFF", accent: "#1AEBFF",
    primaryButton: "#FFFF00", primaryButtonHover: "#FFFF00", primaryButtonPressed: "#FFFF00", primaryButtonText: "#000000",
    askAiButton: "#FFFF00", askAiButtonText: "#000000",
  },
  editor: {
    background: "#000000", text: "#FFFFFF", keyword: "#1AEBFF", function: "#FFFFFF", string: "#CE9178", number: "#B5CEA8",
    comment: "#7CA668", operator: "#1AEBFF", selection: "#264F78", currentLine: "#0A0A0A", lineNumber: "#FFFFFF", activeLineNumber: "#1AEBFF",
  },
};

/** A built-in theme with a look of its own. Its bars take the side bar color. */
function named(
  from: Theme, id: string, name: string,
  c: { titleBar: string; line: string; sideBar: string; panel: string; border: string; text: string; muted: string; accent: string; button: string; buttonText: string; askAi: string },
  editor: Omit<EditorColours, "lineNumber" | "activeLineNumber" | "operator">,
): Theme {
  const theme = extendTheme(from, id, name, {
    titleBar: c.titleBar, titleBarText: "#FFFFFF", titleBarLine: c.line, sideBar: c.sideBar,
    // Dark on a light theme, light on a dark one.
    frameLine: c.text,
    pageBackground: c.sideBar, panelBackground: c.panel, barBackground: c.sideBar, border: c.border,
    text: c.text, mutedText: c.muted, accent: c.accent, primaryButton: c.button, askAiButton: c.askAi,
  }, editor);
  return { ...theme, colors: { ...theme.colors, primaryButtonText: c.buttonText, askAiButtonText: "#FFFFFF" } };
}

const ARGON = named(LIGHT, "argon", "Argon",
  { titleBar: "#27187E", line: "#8B7CF0", sideBar: "#EBEBF5", panel: "#FFFFFF", border: "#E0E0E0", text: "#1F1B33", muted: "#5C5C66", accent: "#27187E", button: "#27187E", buttonText: "#FFFFFF", askAi: "#B8461F" },
  { background: "#FFFFFF", text: "#1F1B33", keyword: "#3F2BC4", function: "#00687A", string: "#A3245B", number: "#8A5300", comment: "#6C6985", selection: "#DDD9F8", currentLine: "#F4F3FC" });

const BROMINE = named(LIGHT, "bromine", "Bromine",
  { titleBar: "#3D2433", line: "#D97757", sideBar: "#FAF6F4", panel: "#FFFFFF", border: "#E6DCD7", text: "#241E1C", muted: "#6E625E", accent: "#A83E1E", button: "#73463A", buttonText: "#FFFFFF", askAi: "#3B5978" },
  { background: "#FFFFFF", text: "#241E1C", keyword: "#A83E1E", function: "#3B5978", string: "#7D3554", number: "#0F6B7A", comment: "#81736E", selection: "#FBEAE3", currentLine: "#FCF7F4" });

const IODINE = named(LIGHT, "iodine", "Iodine",
  { titleBar: "#123C3A", line: "#3FB8AE", sideBar: "#EFF6F5", panel: "#FFFFFF", border: "#D3E3E1", text: "#16302E", muted: "#4F6A67", accent: "#0F6E67", button: "#0F6E67", buttonText: "#FFFFFF", askAi: "#8A3B62" },
  { background: "#FBFDFD", text: "#16302E", keyword: "#0F6E67", function: "#7A4E00", string: "#8A3B62", number: "#2F5DA8", comment: "#5C7774", selection: "#CBE8E4", currentLine: "#EFF8F6" });

const KRYPTON = named(DARK, "krypton", "Krypton",
  { titleBar: "#121816", line: "#4E9F50", sideBar: "#161D1A", panel: "#1B221F", border: "#2A3630", text: "#E6ECE8", muted: "#8A9990", accent: "#6ECB74", button: "#4E9F50", buttonText: "#0B120D", askAi: "#6F5DD9" },
  { background: "#151B18", text: "#E6ECE8", keyword: "#6ECB74", function: "#67C3D0", string: "#E5B567", number: "#B39DDB", comment: "#75897C", selection: "#263D2E", currentLine: "#1C2520" });

const SODIUM = named(DARK, "sodium", "Sodium",
  { titleBar: "#2B1D0E", line: "#F0A030", sideBar: "#241A11", panel: "#1D150E", border: "#453321", text: "#F5EADB", muted: "#B39E85", accent: "#FFB347", button: "#E8962E", buttonText: "#1E1206", askAi: "#3E7C85" },
  { background: "#191109", text: "#F5EADB", keyword: "#FFB347", function: "#E8D27A", string: "#F28F6B", number: "#D7A6F0", comment: "#98846E", selection: "#4A3318", currentLine: "#261B10" });

/** The themes that ship with the app, in the order they are listed. */
export const BUILT_IN_THEMES: readonly Theme[] = [LIGHT, DARK, HIGH_CONTRAST, ARGON, BROMINE, IODINE, KRYPTON, SODIUM];

export function builtInTheme(id: string): Theme | undefined {
  return BUILT_IN_THEMES.find((t) => t.id === id);
}

/** The theme to use for a saved id: a built-in, else a custom theme from a file, else the default (Light). */
export function pickTheme(id: string, custom: readonly Theme[]): Theme {
  return builtInTheme(id) ?? custom.find((t) => t.id === id) ?? LIGHT;
}
