import { describe, expect, it } from "vitest";
import { decodeText, encodeText } from "../../src/core/text/encoding";
import type { TextEncoding } from "../../src/core/text/encoding";
import { placeWindow, readWindowState } from "../../src/core/window/bounds";

describe("text encoding", () => {
  it.each<TextEncoding>(["utf8", "utf8-bom", "utf16le", "utf16be"])("reads and writes %s without a change", (encoding) => {
    const text = "select 'é 日本 😀' from dual\r\n";
    const bytes = encodeText(text, encoding);
    expect(decodeText(bytes)).toEqual({ ok: true, text, encoding });
  });
  it("matches what Windows writes for UTF-16", () => {
    expect([...encodeText("A", "utf16le")]).toEqual([0xff, 0xfe, 0x41, 0]);
    expect([...encodeText("A", "utf16be")]).toEqual([0xfe, 0xff, 0, 0x41]);
  });
  it.each([
    ["ANSI text with an accent", [0x63, 0x61, 0x66, 0xe9]],
    ["UTF-16 without a mark", [0x41, 0, 0x42, 0]],
    ["half a UTF-16 character", [0xff, 0xfe, 0x41]],
    ["a program", [0x4d, 0x5a, 0x90, 0]],
  ])("refuses %s", (_name, bytes) => {
    expect(decodeText(new Uint8Array(bytes))).toEqual({ ok: false });
  });
  it("reads an empty file", () => {
    expect(decodeText(new Uint8Array())).toEqual({ ok: true, text: "", encoding: "utf8" });
  });
});

describe("the place of the window", () => {
  const screens = [{ x: 0, y: 0, width: 1920, height: 1040 }];
  const saved = { x: 100, y: 50, width: 1400, height: 900, maximized: false };
  it("is kept while it is on a screen, also on a second one", () => {
    expect(placeWindow(saved, screens)).toEqual({ x: 100, y: 50, width: 1400, height: 900 });
    expect(placeWindow({ ...saved, x: 2000 }, [...screens, { x: 1920, y: 0, width: 1920, height: 1040 }])).toMatchObject({ x: 2000 });
  });
  it("is the default when the screen is gone, and never too small", () => {
    expect(placeWindow({ ...saved, x: 2000 }, screens)).toBeNull();
    expect(placeWindow({ ...saved, y: 1040 }, screens)).toBeNull();
    expect(placeWindow(null, screens)).toBeNull();
    expect(placeWindow({ ...saved, width: 10, height: 10 }, screens)).toMatchObject({ width: 900, height: 600 });
  });
  it("is not read from a damaged file", () => {
    expect(readWindowState(saved)).toEqual(saved);
    for (const bad of [null, "x", {}, { ...saved, x: "1" }, { ...saved, width: 0 }, { ...saved, y: 1.5 }, { ...saved, x: 1e9 }, { ...saved, maximized: 1 }]) expect(readWindowState(bad)).toBeNull();
  });
});
