/** The saved look of the editor, as Monaco's options. */

import type * as monaco from "monaco-editor/editor/editor.api";
import { EDITOR_FONTS, TAB_KEYS } from "../../core/preferences/preferences";
import type { Preferences } from "../../core/preferences/preferences";

/** How the editor looks: font, text size, word wrap, line numbers and indent guides. */
export type EditorLook = Pick<Preferences, "editorFont" | "editorFontSize" | "tabKey" | "wordWrap" | "lineNumbers" | "indentGuides" | "showWhitespace">;

/** What Tab types, for one text. Monaco keeps this with each text and not with the editor. */
export function tabOptions(look: EditorLook): monaco.editor.ITextModelUpdateOptions {
  const key = TAB_KEYS.find((t) => t.id === look.tabKey) ?? TAB_KEYS[1];
  return { tabSize: key.width, indentSize: key.width, insertSpaces: key.spaces !== null };
}

/** Monaco's option values for the saved look. */
export function lookOptions(look: EditorLook): monaco.editor.IEditorOptions {
  return {
    fontSize: look.editorFontSize,
    fontFamily: EDITOR_FONTS.find((f) => f.id === look.editorFont)?.css ?? "Consolas, monospace",
    wordWrap: look.wordWrap ? "on" : "off",
    lineNumbers: look.lineNumbers ? "on" : "off",
    guides: { indentation: look.indentGuides },
    renderWhitespace: look.showWhitespace ? "all" : "none",
  };
}
