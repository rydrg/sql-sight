/**
 * The theme file people edit by hand. It names a built-in theme to start from and lists only the
 * colors that differ. It may hold // and /* *\/ comments, so the example can explain every value.
 */

import { APP_COLOURS, BUILT_IN_THEMES, EDITOR_COLOURS, THEME_ID, builtInTheme, extendTheme, isHex } from "./theme";
import type { Theme } from "./theme";

export const THEME_SCHEMA_VERSION = 2;
/** The file that describes theme files to a code editor. It sits beside them. */
export const SCHEMA_FILE = "theme.schema.json";
const TOP_KEYS = ["$schema", "schemaVersion", "id", "name", "extends", "colors", "editor"];

export type Checked<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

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

/** Drop a comma before a closing bracket, outside quoted text, so that any line of a file can be switched on or off. */
export function stripTrailingCommas(text: string): string {
  return text.replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_match, quoted: string | undefined) => quoted ?? "");
}

/** Read a theme file's text (comments and trailing commas allowed) as a theme. */
export function parseThemeText(text: string): Checked<Theme> {
  let raw: unknown;
  try {
    raw = JSON.parse(stripTrailingCommas(stripComments(text)));
  } catch {
    return { ok: false, message: "The file is not valid JSON. Look for a missing comma, quote or bracket." };
  }
  return themeFromFile(raw);
}

/** One block of colors: every name must be known, and every value a hex color. */
function colourBlock<K extends string>(raw: unknown, key: string, known: readonly { readonly name: K }[]): Checked<Partial<Record<K, string>>> {
  if (raw === undefined) return { ok: true, value: {} };
  if (!isObject(raw)) return { ok: false, message: `"${key}" must be a list of names and colors.` };
  const value: Partial<Record<K, string>> = {};
  for (const [name, colour] of Object.entries(raw)) {
    const found = known.find((c) => c.name === name);
    if (found === undefined) return { ok: false, message: `"${key}" has a name that is not known: ${name.slice(0, 40)}.` };
    if (!isHex(colour)) return { ok: false, message: `"${key}" ${name} must be a color like #1A2B3C.` };
    value[found.name] = colour;
  }
  return { ok: true, value };
}

/** Check a parsed theme file and return the theme it describes. */
export function themeFromFile(raw: unknown): Checked<Theme> {
  const bad = (message: string): Checked<Theme> => ({ ok: false, message });
  if (!isObject(raw)) return bad("The theme is not an object.");
  const unknown = Object.keys(raw).find((k) => !TOP_KEYS.includes(k));
  if (unknown !== undefined) return bad(`The theme has a field that is not known: ${unknown.slice(0, 40)}.`);
  if (raw["$schema"] !== undefined && typeof raw["$schema"] !== "string") return bad('"$schema" must be text.');
  if (raw["schemaVersion"] !== THEME_SCHEMA_VERSION) return bad(`"schemaVersion" must be ${String(THEME_SCHEMA_VERSION)}.`);
  const id = raw["id"];
  if (typeof id !== "string" || !THEME_ID.test(id)) return bad('"id" must be lower-case letters, digits and dashes, up to 40 characters.');
  const name = raw["name"];
  if (typeof name !== "string" || name.trim() === "" || name.length > 40) return bad('"name" must be 1 to 40 characters.');
  const from = typeof raw["extends"] === "string" ? builtInTheme(raw["extends"]) : undefined;
  if (from === undefined) return bad(`"extends" must be one of: ${BUILT_IN_THEMES.map((t) => t.id).join(", ")}.`);
  const colors = colourBlock(raw["colors"], "colors", APP_COLOURS);
  if (!colors.ok) return colors;
  const editor = colourBlock(raw["editor"], "editor", EDITOR_COLOURS);
  if (!editor.ok) return editor;
  return { ok: true, value: extendTheme(from, id, name.trim(), colors.value, editor.value) };
}

/** The commented example left in the themes folder: a theme to copy and change. */
export function exampleThemeText(): string {
  const base = builtInTheme("dark") as Theme;
  const changed: Readonly<Record<string, string>> = { accent: "#7AA2F7", titleBar: "#16161E", background: "#1A1B26", keyword: "#BB9AF7", string: "#9ECE6A" };
  const block = (colours: readonly { readonly name: string; readonly describes: string }[], values: Readonly<Record<string, string>>): string =>
    colours
      .map((c) => {
        const set = changed[c.name] !== undefined && !(c.name === "background" && values === base.colors);
        const value = set ? (changed[c.name] as string) : (values[c.name] as string);
        return `    // ${c.describes}\n    ${set ? "" : "// "}"${c.name}": "${value}",`;
      })
      .join("\n");
  return [
    "// SQL Sight theme file. Copy this file, name the copy <id>.json (the id below), and change the values.",
    "// A theme starts from a built-in theme and lists only the colors that differ. Colors are #RRGGBB.",
    "// Lines starting with // are ignored: remove the // in front of a color to change it.",
    "{",
    `  "$schema": "./${SCHEMA_FILE}",`,
    `  "schemaVersion": ${String(THEME_SCHEMA_VERSION)},`,
    "",
    "  // Lower-case letters, digits and dashes, up to 40 characters. The file must be named <id>.json.",
    '  "id": "example",',
    "",
    "  // The name shown on the theme card (1 to 40 characters).",
    '  "name": "Example",',
    "",
    `  // The built-in theme to start from: ${BUILT_IN_THEMES.map((t) => t.id).join(", ")}.`,
    `  "extends": "${base.id}",`,
    "",
    "  // The app around the editor.",
    '  "colors": {',
    block(APP_COLOURS, base.colors),
    "  },",
    "",
    "  // The SQL editor.",
    '  "editor": {',
    block(EDITOR_COLOURS, base.editor),
    "  }",
    "}",
    "",
  ].join("\n");
}

/** A JSON schema for theme files, made from the same names the reader accepts. */
export function themeSchemaText(): string {
  const colour = (description: string): object => ({ type: "string", format: "color-hex", pattern: "^#[0-9a-fA-F]{6}$", description });
  const block = (colours: readonly { readonly name: string; readonly describes: string }[]): object => ({
    type: "object",
    additionalProperties: false,
    properties: Object.fromEntries(colours.map((c) => [c.name, colour(c.describes)])),
  });
  const schema = {
    $schema: "http://json-schema.org/draft-07/schema#",
    title: "SQL Sight theme",
    // VS Code reads these two, so that comments in a theme file are not marked as errors.
    allowComments: true,
    allowTrailingCommas: true,
    type: "object",
    additionalProperties: false,
    required: ["schemaVersion", "id", "name", "extends"],
    properties: {
      $schema: { type: "string" },
      schemaVersion: { const: THEME_SCHEMA_VERSION },
      id: { type: "string", pattern: THEME_ID.source, description: "The file must be named <id>.json." },
      name: { type: "string", minLength: 1, maxLength: 40 },
      extends: { enum: BUILT_IN_THEMES.map((t) => t.id), description: "The built-in theme to start from." },
      colors: block(APP_COLOURS),
      editor: block(EDITOR_COLOURS),
    },
  };
  return `${JSON.stringify(schema, null, 2)}\n`;
}
