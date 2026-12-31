/**
 * Themes: the four built-in looks and the JSON files people can edit to make their own.
 * Pure rules: what a theme file holds, how it is checked, and the built-in themes.
 * Every colour must be a six-digit hex value; anything else makes the file invalid.
 */

export type ThemeBase = "light" | "dark" | "high-contrast";
export type MonacoThemeName = "vs" | "vs-dark" | "hc-black";

export interface ThemeChrome {
  readonly titleBarBg: string;
  readonly titleBarFg: string;
  readonly railBg: string;
  readonly askAiBg: string;
  readonly askAiFg: string;
}

export interface ThemeFile {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly name: string;
  readonly base: ThemeBase;
  readonly monacoTheme: MonacoThemeName;
  readonly chrome: ThemeChrome;
  readonly brandAccent: string;
  /** Fluent v9 colour tokens to replace, by token name (for example colorNeutralBackground1). Optional. */
  readonly fluentOverrides?: Readonly<Record<string, string>>;
}

export type Checked<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

export const THEME_SCHEMA_VERSION = 1;
export const THEME_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const TOKEN_NAME = /^color[A-Za-z0-9]{1,60}$/;
const HEX = /^#[0-9a-fA-F]{6}$/;
export const MAX_OVERRIDES = 200;
export const DEFAULT_THEME_ID = "splash";

export const isHex = (value: unknown): value is string => typeof value === "string" && HEX.test(value);

/** Black or white, whichever has the higher contrast ratio on the colour. */
export function readableOn(hex: string): "#FFFFFF" | "#000000" {
  if (!isHex(hex)) return "#FFFFFF";
  const channel = (start: number): number => {
    const c = parseInt(hex.slice(start, start + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  // Black wins when the colour is lighter than the point where both give the same ratio (about 0.179).
  return luminance > 0.179 ? "#000000" : "#FFFFFF";
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Check a value that claims to be a theme file. Exact keys; any bad colour makes the whole theme invalid. */
export function validateTheme(raw: unknown): Checked<ThemeFile> {
  const bad = (message: string): Checked<ThemeFile> => ({ ok: false, message });
  if (!isObject(raw)) return bad("The theme is not an object.");
  const allowed = ["schemaVersion", "id", "name", "base", "monacoTheme", "chrome", "brandAccent", "fluentOverrides"];
  if (Object.keys(raw).some((k) => !allowed.includes(k))) return bad("The theme has a field that is not known.");
  if (raw["schemaVersion"] !== THEME_SCHEMA_VERSION) return bad("The theme version is not supported.");
  const id = raw["id"];
  if (typeof id !== "string" || !THEME_ID.test(id)) return bad("The theme id must be lower-case letters, digits and dashes.");
  const name = raw["name"];
  if (typeof name !== "string" || name.trim() === "" || name.length > 40) return bad("The theme name must be 1 to 40 characters.");
  const base = raw["base"];
  if (base !== "light" && base !== "dark" && base !== "high-contrast") return bad('The base must be "light", "dark" or "high-contrast".');
  const monaco = raw["monacoTheme"];
  if (monaco !== "vs" && monaco !== "vs-dark" && monaco !== "hc-black") return bad('The editor theme must be "vs", "vs-dark" or "hc-black".');
  const chrome = raw["chrome"];
  if (!isObject(chrome) || Object.keys(chrome).sort().join(",") !== "askAiBg,askAiFg,railBg,titleBarBg,titleBarFg") return bad("The chrome colours are not complete.");
  const slots = ["titleBarBg", "titleBarFg", "railBg", "askAiBg", "askAiFg"] as const;
  for (const slot of slots) if (!isHex(chrome[slot])) return bad(`The colour ${slot} must look like #1A2B3C.`);
  const accent = raw["brandAccent"];
  if (!isHex(accent)) return bad("The accent colour must look like #1A2B3C.");
  let overrides: Record<string, string> | undefined;
  if (raw["fluentOverrides"] !== undefined) {
    const o = raw["fluentOverrides"];
    if (!isObject(o) || Object.keys(o).length > MAX_OVERRIDES) return bad("The Fluent overrides are not valid.");
    overrides = {};
    for (const [key, value] of Object.entries(o)) {
      if (!TOKEN_NAME.test(key) || !isHex(value)) return bad(`The override ${key.slice(0, 40)} must be a colour token with a value like #1A2B3C.`);
      overrides[key] = value;
    }
  }
  const value: ThemeFile = {
    schemaVersion: 1,
    id,
    name: name.trim(),
    base,
    monacoTheme: monaco,
    chrome: {
      titleBarBg: chrome["titleBarBg"] as string,
      titleBarFg: chrome["titleBarFg"] as string,
      railBg: chrome["railBg"] as string,
      askAiBg: chrome["askAiBg"] as string,
      askAiFg: chrome["askAiFg"] as string,
    },
    brandAccent: accent,
    ...(overrides === undefined ? {} : { fluentOverrides: overrides }),
  };
  return { ok: true, value };
}

const ASK_AI = "#B8461F";

/** The four themes that ship with the app. They cannot be deleted; editing one saves a copy. */
export const BUILT_IN_THEMES: readonly ThemeFile[] = [
  {
    schemaVersion: 1,
    id: "splash",
    name: "Splash",
    base: "light",
    monacoTheme: "vs",
    chrome: { titleBarBg: "#27187E", titleBarFg: "#FFFFFF", railBg: "#EBEBF5", askAiBg: ASK_AI, askAiFg: "#FFFFFF" },
    brandAccent: "#27187E",
    fluentOverrides: { colorBrandBackground: "#27187E", colorBrandBackgroundHover: "#20146A", colorBrandBackgroundPressed: "#1A1055", colorNeutralBackground1: "#FFFFFF", colorNeutralBackground3: "#F5F5F5", colorNeutralStroke2: "#E0E0E0" },
  },
  {
    schemaVersion: 1,
    id: "light",
    name: "Light",
    base: "light",
    monacoTheme: "vs",
    chrome: { titleBarBg: "#F3F3F3", titleBarFg: "#242424", railBg: "#F3F3F3", askAiBg: ASK_AI, askAiFg: "#FFFFFF" },
    brandAccent: "#0F6CBD",
    fluentOverrides: { colorBrandBackground: "#0F6CBD", colorBrandBackgroundHover: "#115EA3", colorBrandBackgroundPressed: "#0C3B5E", colorNeutralBackground1: "#FFFFFF", colorNeutralBackground3: "#F5F5F5", colorNeutralStroke2: "#E0E0E0" },
  },
  {
    schemaVersion: 1,
    id: "dark",
    name: "Dark",
    base: "dark",
    monacoTheme: "vs-dark",
    chrome: { titleBarBg: "#1F1F1F", titleBarFg: "#FFFFFF", railBg: "#1F1F1F", askAiBg: ASK_AI, askAiFg: "#FFFFFF" },
    brandAccent: "#479EF5",
    fluentOverrides: { colorBrandBackground: "#115EA3", colorBrandBackgroundHover: "#0F6CBD", colorBrandBackgroundPressed: "#0C3B5E", colorNeutralBackground1: "#141414", colorNeutralBackground3: "#292929", colorNeutralStroke2: "#3D3D3D" },
  },
  {
    schemaVersion: 1,
    id: "high-contrast",
    name: "High Contrast",
    base: "high-contrast",
    monacoTheme: "hc-black",
    chrome: { titleBarBg: "#000000", titleBarFg: "#FFFFFF", railBg: "#000000", askAiBg: "#FFFF00", askAiFg: "#000000" },
    brandAccent: "#1AEBFF",
    fluentOverrides: {
      colorBrandBackground: "#FFFF00",
      colorBrandBackgroundHover: "#FFFF00",
      colorBrandBackgroundPressed: "#FFFF00",
      colorNeutralForegroundOnBrand: "#000000",
      colorNeutralBackground1: "#000000",
      colorNeutralBackground2: "#000000",
      colorNeutralBackground3: "#000000",
      colorNeutralStroke2: "#FFFFFF",
    },
  },
];

export function builtInTheme(id: string): ThemeFile | undefined {
  return BUILT_IN_THEMES.find((t) => t.id === id);
}

/** The theme to use for a saved id: a built-in, else a custom theme from a file, else the default (Splash). */
export function pickTheme(id: string, custom: readonly ThemeFile[]): ThemeFile {
  return builtInTheme(id) ?? custom.find((t) => t.id === id) ?? (builtInTheme(DEFAULT_THEME_ID) as ThemeFile);
}
