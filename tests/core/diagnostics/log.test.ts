import { describe, expect, it } from "vitest";
import { addressShape, cleanValue, describeError, formatLine } from "../../../src/core/diagnostics/log";

describe("diagnostic log lines", () => {
  it("keeps the host and path of an address and drops the query, fragment and user name", () => {
    expect(addressShape("https://user:pw@tenant.example.com/xmlpserver/login?token=SECRET#frag")).toBe("https://tenant.example.com/xmlpserver/login");
    expect(addressShape("https://idp.example.com:8443/a")).toBe("https://idp.example.com:8443/a");
    expect(addressShape("not an address")).toBe("unreadable");
  });
  it("hides the user name in the path of a report in My Folders", () => {
    for (const path of ["~first.last/Team/Report.xdo", "%7Efirst.last%40example.com/Report.xdo"]) {
      expect(addressShape(`https://tenant.example.com/xmlpserver/${path}?x=1`)).toBe("https://tenant.example.com/xmlpserver/~(hidden)");
      // A line is cleaned a second time when it is written.
      expect(cleanValue(addressShape(`https://tenant.example.com/xmlpserver/${path}`))).toBe('"https://tenant.example.com/xmlpserver/~(hidden)"');
      expect(cleanValue(`failed: https://tenant.example.com/xmlpserver/${path}`)).not.toContain("first.last");
    }
  });
  it("strips queries from addresses inside text", () => {
    const text = cleanValue("failed to load https://idp.example.com/auth?code=SECRET&state=2 then stopped");
    expect(text).not.toContain("SECRET");
    expect(text).toContain("https://idp.example.com/auth");
  });
  it("puts each value on one line, quoted, and limits its length", () => {
    expect(cleanValue("a\nb\r\nc")).toBe('"a b c"');
    expect(cleanValue("x".repeat(500)).length).toBeLessThan(210);
    expect(cleanValue(null)).toBe("-");
    expect(cleanValue(undefined)).toBe("-");
    expect(cleanValue(42)).toBe("42");
    expect(cleanValue(true)).toBe("true");
    expect(cleanValue("   ")).toBe("-");
  });
  it("formats a line and refuses odd field names", () => {
    const line = formatLine("2026-12-18T10:00:00.000Z", "http.response", { status: 200, kind: "html", "bad name": "x", "a=b": "y" });
    expect(line).toBe('2026-12-18T10:00:00.000Z http.response status=200 kind="html"');
    expect(formatLine("t", "we ird\nevent")).toBe("t we_ird_event");
  });
  it("describes an error by name, message and code, with no stack", () => {
    const error = new Error("fetch failed", { cause: Object.assign(new Error("getaddrinfo ENOTFOUND host"), { code: "ENOTFOUND" }) });
    const described = describeError(error);
    expect(described.errorName).toBe("Error");
    expect(described.errorMessage).toContain("getaddrinfo ENOTFOUND host");
    expect(described.errorCode).toBe("ENOTFOUND");
    expect(describeError("text")).toEqual({ errorName: "string", errorMessage: "-", errorCode: "-" });
  });
});
