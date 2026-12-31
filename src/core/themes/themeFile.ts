/**
 * The theme file people edit by hand. It uses plain names (titleBar, sideBar, accent and so on) and may
 * hold // and /* *\/ comments, so a template can explain every value. `themeFromFile` turns it into the
 * app's own ThemeFile; `themeFileText` writes a commented file from a theme. Files in the older layout
 * (base, monacoTheme, chrome, fluentOverrides) are still read.
 */

import { isHex, validateTheme } from "./theme";
import type { Checked, MonacoThemeName, ThemeFile } from "./theme";

/** The look of the SQL text area, by plain name. */
const EDITOR_STYLES: Readonly<Record<string, MonacoThemeName>> = { light: "vs", dark: "vs-dark", "high-contrast": "hc-black" };
const EDITOR_STYLE_NAMES: Readonly<Record<MonacoThemeName, string>> = { vs: "light", "vs-dark": "dark", "hc-black": "high-contrast" };

/** The optional colours, by plain name, and the internal colour each one sets. */
export const THEME_COLOURS: readonly { readonly name: string; readonly token: string; readonly describes: string }[] = [
  { name: "primaryButton", token: "colorBrandBackground", describes: "Main buttons, such as Run, and selected items." },
  { name: "primaryButtonHover", token: "colorBrandBackgroundHover", describes: "A main button while the mouse is over it." },
  { name: "primaryButtonPressed", token: "colorBrandBackgroundPressed", describes: "A main button while it is pressed." },
  { name: "primaryButtonText", token: "colorNeutralForegroundOnBrand", describes: "Text on a main button." },
  { name: "pageBackground", token: "colorNeutralBackground2", describes: "The background behind the panels." },
  { name: "panelBackground", token: "colorNeutralBackground1", describes: "Panels, dialogs, lists and the results grid." },
  { name: "barBackground", token: "colorNeutralBackground3", describes: "Toolbars and the status bar at the bottom." },
  { name: "border", token: "colorNeutralStroke2", describes: "Thin lines around and between areas." },
  { name: "text", token: "colorNeutralForeground1", describes: "Normal text." },
  { name: "mutedText", token: "colorNeutralForeground3", describes: "Less important text, such as hints and the status bar." },
];

const TOP_KEYS = ["schemaVersion", "id", "name", "appearance", "editorStyle", "accent", "titleBar", "sideBar", "askAiButton", "colors"];
const LEGACY_KEYS = ["monacoTheme", "chrome", "base", "brandAccent", "fluentOverrides"];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Remove // and /* *\/ comments that are outside quoted text. Quoted text, including a "//" inside it, is left alone. */
export function stripComments(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i] as string;
    const next = text[i + 1];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
    } else if (ch === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      // An unfinished comment swallows the rest, which then fails to parse as a whole.
      i = end === -1 ? text.length : end + 2;
      out += " ";
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

/** Read a theme file's text (comments allowed) as a theme. */
export function parseThemeText(text: string): Checked<ThemeFile> {
  let raw: unknown;
  try {
    raw = JSON.parse(stripComments(text));
  } catch {
    return { ok: false, message: "The file is not valid JSON." };
  }
  return themeFromFile(raw);
}

/** Check a parsed theme file, in the plain layout or the older one, and return the app's theme. */
export function themeFromFile(raw: unknown): Checked<ThemeFile> {
  if (!isObject(raw)) return { ok: false, message: "The theme is not an object." };
  const legacy = LEGACY_KEYS.some((k) => k in raw);
  if (legacy) return validateTheme(raw);
  const bad = (message: string): Checked<ThemeFile> => ({ ok: false, message });
  if (Object.keys(raw).some((k) => !TOP_KEYS.includes(k))) return bad("The theme has a field that is not known.");

  const appearance = raw["appearance"];
  if (appearance !== "light" && appearance !== "dark" && appearance !== "high-contrast") return bad('"appearance" must be "light", "dark" or "high-contrast".');
  const editorStyle = raw["editorStyle"];
  if (typeof editorStyle !== "string" || EDITOR_STYLES[editorStyle] === undefined) return bad('"editorStyle" must be "light", "dark" or "high-contrast".');
  if (!isHex(raw["accent"])) return bad('"accent" must be a colour like #1A2B3C.');

  const group = (key: string, fields: readonly string[]): Record<string, string> | string => {
    const value = raw[key];
    if (!isObject(value) || Object.keys(value).sort().join(",") !== [...fields].sort().join(",")) return `"${key}" must hold exactly: ${fields.join(", ")}.`;
    for (const field of fields) if (!isHex(value[field])) return `"${key}" ${field} must be a colour like #1A2B3C.`;
    return value as Record<string, string>;
  };
  const titleBar = group("titleBar", ["background", "text"]);
  if (typeof titleBar === "string") return bad(titleBar);
  const sideBar = group("sideBar", ["background"]);
  if (typeof sideBar === "string") return bad(sideBar);
  const askAi = group("askAiButton", ["background", "text"]);
  if (typeof askAi === "string") return bad(askAi);

  const overrides: Record<string, string> = {};
  if (raw["colors"] !== undefined) {
    const colors = raw["colors"];
    if (!isObject(colors)) return bad('"colors" must be a list of names and colours.');
    for (const [name, value] of Object.entries(colors)) {
      const known = THEME_COLOURS.find((c) => c.name === name);
      if (known === undefined) return bad(`"colors" has a name that is not known: ${name.slice(0, 40)}.`);
      if (!isHex(value)) return bad(`"colors" ${name} must be a colour like #1A2B3C.`);
      overrides[known.token] = value;
    }
  }
  return validateTheme({
    schemaVersion: raw["schemaVersion"],
    id: raw["id"],
    name: raw["name"],
    base: appearance,
    monacoTheme: EDITOR_STYLES[editorStyle],
    chrome: { titleBarBg: titleBar["background"], titleBarFg: titleBar["text"], railBg: sideBar["background"], askAiBg: askAi["background"], askAiFg: askAi["text"] },
    brandAccent: raw["accent"],
    ...(Object.keys(overrides).length === 0 ? {} : { fluentOverrides: overrides }),
  });
}

/** A theme as a commented file in the plain layout: a template to copy and change. */
export function themeFileText(theme: ThemeFile): string {
  const o = theme.fluentOverrides ?? {};
  const colours = THEME_COLOURS.filter((c) => o[c.token] !== undefined);
  const colourLines = colours.map((c, i) => `    // ${c.describes}\n    "${c.name}": "${o[c.token] as string}"${i < colours.length - 1 ? "," : ""}`);
  const colourBlock = colours.length === 0 ? "{}" : `{\n${colourLines.join("\n")}\n  }`;
  const lines = [
    "// SQL Sight theme file. Copy this file, rename the copy to <id>.json (the id below), and change the values.",
    "// Lines starting with // are comments and are ignored. Colours are written as #RRGGBB (six hex digits).",
    "// The theme appears in Settings > General > Theme the next time the app starts. A file with a mistake is skipped.",
    "{",
    '  "schemaVersion": 1,',
    "",
    "  // The theme's id: lower-case letters, digits and dashes, up to 40 characters. The file must be named <id>.json.",
    `  "id": "${theme.id}",`,
    "",
    "  // The name shown in the Theme list (1 to 40 characters).",
    `  "name": "${theme.name}",`,
    "",
    '  // The starting palette for everything not set below: "light", "dark" or "high-contrast".',
    `  "appearance": "${theme.base}",`,
    "",
    '  // The look of the SQL text area: "light", "dark" or "high-contrast".',
    `  "editorStyle": "${EDITOR_STYLE_NAMES[theme.monacoTheme]}",`,
    "",
    "  // Links, focus rings, selected tabs and other highlights.",
    `  "accent": "${theme.brandAccent}",`,
    "",
    "  // The strip at the top of the window. Text is the colour of the menu names and the window buttons.",
    '  "titleBar": {',
    `    "background": "${theme.chrome.titleBarBg}",`,
    `    "text": "${theme.chrome.titleBarFg}"`,
    "  },",
    "",
    "  // The narrow strip of icons at the left.",
    '  "sideBar": {',
    `    "background": "${theme.chrome.railBg}"`,
    "  },",
    "",
    '  // The "Ask AI" button.',
    '  "askAiButton": {',
    `    "background": "${theme.chrome.askAiBg}",`,
    `    "text": "${theme.chrome.askAiFg}"`,
    "  },",
    "",
    "  // Optional. Remove any line you do not need; a missing colour comes from the appearance above.",
    `  "colors": ${colourBlock}`,
    "}",
    "",
  ];
  return lines.join("\n");
}
