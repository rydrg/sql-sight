import { describe, expect, it } from "vitest";
import { BUILT_IN_THEMES } from "../../../src/core/themes/theme";
import { parseThemeText, stripComments, themeFileText, themeFromFile, THEME_COLOURS } from "../../../src/core/themes/themeFile";

const first = BUILT_IN_THEMES[0] as (typeof BUILT_IN_THEMES)[number];
const light = BUILT_IN_THEMES[1] as (typeof BUILT_IN_THEMES)[number];
const dark = BUILT_IN_THEMES[2] as (typeof BUILT_IN_THEMES)[number];
const plain = () => JSON.parse(stripComments(themeFileText({ ...light, id: "mine", name: "Mine" }))) as Record<string, unknown>;

describe("theme file comments", () => {
  it("removes line and block comments outside quotes", () => {
    expect(JSON.parse(stripComments('{ // note\n "a": 1, /* more */ "b": 2 }'))).toEqual({ a: 1, b: 2 });
  });
  it("leaves // and /* inside quoted text alone", () => {
    expect(JSON.parse(stripComments('{ "a": "http://x // y /* z */", "b": "q\\"//" }'))).toEqual({ a: "http://x // y /* z */", b: 'q"//' });
  });
  it("fails safely on an unfinished comment or broken text", () => {
    expect(parseThemeText('{ "a": 1 /* never ends').ok).toBe(false);
    expect(parseThemeText("not json").ok).toBe(false);
  });
});

describe("the plain theme file", () => {
  it("round-trips every built-in theme through the commented template", () => {
    for (const theme of BUILT_IN_THEMES) {
      const read = parseThemeText(themeFileText(theme));
      expect(read.ok).toBe(true);
      if (read.ok) expect(read.value).toEqual(theme);
    }
  });
  it("uses plain names, not the app's inner ones", () => {
    const text = themeFileText(first);
    for (const inner of ["monaco", "fluent", "chrome", "brandAccent", "colorNeutral", "colorBrand", "railBg", "titleBarBg", "base\""]) expect(text.toLowerCase()).not.toContain(inner.toLowerCase());
    expect(text).toContain("// ");
    for (const c of THEME_COLOURS) expect(c.name).not.toMatch(/^color/);
  });
  it("still reads files in the older layout", () => {
    const old = dark;
    const read = themeFromFile({ ...old, id: "older" });
    expect(read.ok).toBe(true);
  });
  it("refuses a bad colour, an unknown colour name, a wrong style and unknown fields", () => {
    const base = plain();
    expect(themeFromFile({ ...base, accent: "red" }).ok).toBe(false);
    expect(themeFromFile({ ...base, editorStyle: "vs" }).ok).toBe(false);
    expect(themeFromFile({ ...base, appearance: "blue" }).ok).toBe(false);
    expect(themeFromFile({ ...base, colors: { nope: "#112233" } }).ok).toBe(false);
    expect(themeFromFile({ ...base, colors: { border: "#12" } }).ok).toBe(false);
    expect(themeFromFile({ ...base, extra: 1 }).ok).toBe(false);
    expect(themeFromFile({ ...base, titleBar: { background: "#112233" } }).ok).toBe(false);
    expect(themeFromFile({ ...base, titleBar: { background: "#112233", text: "#FFFFFF", more: "#000000" } }).ok).toBe(false);
    expect(themeFromFile({ ...base, id: "Bad Id" }).ok).toBe(false);
    expect(themeFromFile(null).ok).toBe(false);
    expect(themeFromFile([]).ok).toBe(false);
  });
  it("accepts a theme without the optional colours", () => {
    const rest = plain();
    delete rest["colors"];
    const read = themeFromFile(rest);
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.value.fluentOverrides).toBeUndefined();
  });
});
