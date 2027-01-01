import { describe, expect, it } from "vitest";
import { decodeText, encodeText } from "../../src/core/text/encoding";
import type { TextEncoding } from "../../src/core/text/encoding";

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
