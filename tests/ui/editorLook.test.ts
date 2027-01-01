import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES, EDITOR_FONTS, TAB_KEYS } from "../../src/core/preferences/preferences";
import { lookOptions, tabOptions } from "../../src/ui/logic/editorLook";

describe("the look of the editor", () => {
  it.each(TAB_KEYS.map((key) => [key.id, key] as const))("types what the setting %s says for Tab", (tabKey, key) => {
    expect(tabOptions({ ...DEFAULT_PREFERENCES, tabKey })).toEqual({ tabSize: key.width, indentSize: key.width, insertSpaces: tabKey !== "tab" });
  });
  it.each(EDITOR_FONTS.map((font) => [font.id, font.css] as const))("uses the font %s", (editorFont, css) => {
    expect(lookOptions({ ...DEFAULT_PREFERENCES, editorFont }).fontFamily).toBe(css);
  });
  it("turns each option on and off by itself", () => {
    const off = { ...DEFAULT_PREFERENCES, editorFontSize: 17, wordWrap: false, lineNumbers: false, indentGuides: false, showWhitespace: false };
    const plain = { fontSize: 17, wordWrap: "off", lineNumbers: "off", guides: { indentation: false }, renderWhitespace: "none" };
    expect(lookOptions(off)).toMatchObject(plain);
    expect(lookOptions({ ...off, wordWrap: true })).toMatchObject({ ...plain, wordWrap: "on" });
    expect(lookOptions({ ...off, lineNumbers: true })).toMatchObject({ ...plain, lineNumbers: "on" });
    expect(lookOptions({ ...off, indentGuides: true })).toMatchObject({ ...plain, guides: { indentation: true } });
    expect(lookOptions({ ...off, showWhitespace: true })).toMatchObject({ ...plain, renderWhitespace: "all" });
  });
});
