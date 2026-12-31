import { describe, expect, it } from "vitest";
import { decodeBase64Utf8, encodeUtf8Base64 } from "../../../src/core/util/base64";

describe("base64", () => {
  it("round-trips ASCII, accents, CJK and emoji", () => {
    for (const s of ["", "select 1 from dual", "caf\u00e9", "\u4e2d\u6587", "\u{1F600}", "a\nb\tc"]) {
      expect(decodeBase64Utf8(encodeUtf8Base64(s))).toBe(s);
    }
  });

  it("matches the known encoding of a plain string", () => {
    expect(encodeUtf8Base64("select * from per_all_people_f where rownum < 5")).toBe(
      "c2VsZWN0ICogZnJvbSBwZXJfYWxsX3Blb3BsZV9mIHdoZXJlIHJvd251bSA8IDU=",
    );
  });

  it("handles large input without a stack overflow", () => {
    const big = "x".repeat(2_000_000);
    expect(decodeBase64Utf8(encodeUtf8Base64(big))).toBe(big);
  });

  it("ignores line breaks inside the base64", () => {
    expect(decodeBase64Utf8("c2Vs\nZWN0\r\n")).toBe("select");
  });

  it("returns null for invalid base64 and for invalid UTF-8", () => {
    expect(decodeBase64Utf8("***not base64***")).toBeNull();
    expect(decodeBase64Utf8(btoa("\xff\xfe"))).toBeNull();
  });
});
