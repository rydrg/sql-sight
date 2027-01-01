import type { Theme } from "../../core/themes/theme";

/** What Monaco's defineTheme takes, without needing Monaco to build it. */
export interface EditorThemeData {
  readonly base: "vs" | "vs-dark" | "hc-black";
  readonly inherit: true;
  readonly rules: { token: string; foreground: string }[];
  readonly colors: Record<string, string>;
}

const BASES = { light: "vs", dark: "vs-dark", "high-contrast": "hc-black" } as const;

/** The editor's look for a theme. The SQL highlighter names its tokens "keyword.sql" and so on. */
export function editorThemeData(theme: Theme): EditorThemeData {
  const e = theme.editor;
  const tokens: readonly (readonly [string, string])[] = [
    ["", e.text],
    ["identifier", e.text],
    ["delimiter", e.text],
    ["keyword", e.keyword],
    ["operator", e.operator],
    ["predefined", e.function],
    ["string", e.string],
    ["number", e.number],
    ["comment", e.comment],
  ];
  return {
    base: BASES[theme.base],
    inherit: true,
    // The base themes have rules of their own for some ".sql" tokens, so both names are set.
    rules: tokens.flatMap(([token, colour]) => (token === "" ? [token] : [token, `${token}.sql`]).map((t) => ({ token: t, foreground: colour.slice(1) }))),
    colors: {
      "editor.background": e.background,
      "editor.foreground": e.text,
      "editor.selectionBackground": e.selection,
      "editor.lineHighlightBackground": e.currentLine,
      "editor.lineHighlightBorder": theme.base === "high-contrast" ? theme.colors.accent : e.currentLine,
      "editorLineNumber.foreground": e.lineNumber,
      "editorLineNumber.activeForeground": e.activeLineNumber,
    },
  };
}
