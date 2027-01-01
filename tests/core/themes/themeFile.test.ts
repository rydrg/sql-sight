import { describe, expect, it } from "vitest";
import { APP_COLOURS, EDITOR_COLOURS, builtInTheme } from "../../../src/core/themes/theme";
import type { Theme } from "../../../src/core/themes/theme";
import { exampleThemeText, parseThemeText, stripComments, stripTrailingCommas, themeFromFile, themeSchemaText } from "../../../src/core/themes/themeFile";

const dark = builtInTheme("dark") as Theme;
const file = { schemaVersion: 2, id: "mine", name: "Mine", extends: "dark" };
const fails = (over: Record<string, unknown>): string => {
  const r = themeFromFile({ ...file, ...over });
  return r.ok ? "" : r.message;
};

describe("theme file comments", () => {
  it("removes line and block comments outside quotes", () => {
    expect(JSON.parse(stripComments('{ // note\n "a": 1, /* more */ "b": 2 }'))).toEqual({ a: 1, b: 2 });
  });
  it("leaves // and /* inside quoted text alone", () => {
    expect(JSON.parse(stripComments('{ "a": "http://x // y /* z */", "b": "q\\"//" }'))).toEqual({ a: "http://x // y /* z */", b: 'q"//' });
  });
  it("allows a comma before a closing bracket, but not inside quoted text", () => {
    expect(JSON.parse(stripTrailingCommas('{ "a": ",}", "b": [1, ], }'))).toEqual({ a: ",}", b: [1] });
    expect(parseThemeText('{ "a": 1,, }').ok).toBe(false);
  });
  it("fails safely on an unfinished comment or broken text", () => {
    expect(parseThemeText('{ "a": 1 /* never ends').ok).toBe(false);
    expect(parseThemeText("not json").ok).toBe(false);
  });
});

describe("a theme file", () => {
  it("is the built-in theme it extends, under its own name", () => {
    expect(themeFromFile(file)).toEqual({ ok: true, value: { ...dark, id: "mine", name: "Mine" } });
  });
  it("replaces only the colors it lists", () => {
    const read = themeFromFile({ ...file, $schema: "./theme.schema.json", colors: { accent: "#123456" }, editor: { keyword: "#654321" } });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.value.colors).toEqual({ ...dark.colors, accent: "#123456" });
    expect(read.value.editor).toEqual({ ...dark.editor, keyword: "#654321" });
  });
  it("is refused with a reason when something is wrong", () => {
    expect(fails({ schemaVersion: 1 })).toContain("schemaVersion");
    expect(fails({ id: "../evil" })).toContain('"id"');
    expect(fails({ name: " " })).toContain('"name"');
    expect(fails({ extends: "splash" })).toContain('"extends"');
    expect(fails({ extends: undefined })).toContain('"extends"');
    expect(fails({ extra: 1 })).toContain("extra");
    expect(fails({ $schema: 1 })).toContain("$schema");
    expect(fails({ colors: { nope: "#112233" } })).toContain("nope");
    expect(fails({ colors: { border: "red" } })).toContain("border");
    expect(fails({ editor: { keyword: "#12" } })).toContain("keyword");
    expect(fails({ editor: [] })).toContain("editor");
    expect(themeFromFile(null).ok).toBe(false);
    expect(themeFromFile([]).ok).toBe(false);
  });
});

describe("the example and the schema", () => {
  it("has an example that reads as a theme, with every color named", () => {
    const text = exampleThemeText();
    const read = parseThemeText(text);
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.value.editor.keyword).toBe("#BB9AF7");
    for (const c of [...APP_COLOURS, ...EDITOR_COLOURS]) expect(text).toContain(`"${c.name}":`);
  });
  it("still reads when every color of the example is switched on", () => {
    const all = exampleThemeText()
      .replace(/\/\/ "(\w+)": "(#\w+)",/g, '"$1": "$2",');
    expect(parseThemeText(all).ok).toBe(true);
  });
  it("describes the same names as the reader, and allows comments", () => {
    const schema = JSON.parse(themeSchemaText()) as { allowComments: boolean; properties: Record<string, { properties?: Record<string, unknown> }> };
    expect(schema.allowComments).toBe(true);
    expect(Object.keys(schema.properties["colors"]?.properties ?? {})).toEqual(APP_COLOURS.map((c) => c.name));
    expect(Object.keys(schema.properties["editor"]?.properties ?? {})).toEqual(EDITOR_COLOURS.map((c) => c.name));
  });
});
