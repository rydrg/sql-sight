import { describe, expect, it } from "vitest";
import { isInside, joinWithin, normalizeWindowsPath, parentOf } from "../../../src/core/path/windowsPath";

function norm(p: string): string {
  const r = normalizeWindowsPath(p);
  if (!r.ok) throw new Error(`expected ok, got ${r.problem}`);
  return r.path;
}

function problem(p: string): string {
  const r = normalizeWindowsPath(p);
  return r.ok ? "ok" : r.problem;
}

describe("normalizeWindowsPath: accepts and canonicalises", () => {
  it.each([
    ["c:\\data\\SQLSight", "C:\\data\\SQLSight"],
    ["C:/data/SQLSight", "C:\\data\\SQLSight"],
    ["C:\\data\\\\SQLSight\\", "C:\\data\\SQLSight"],
    ["C:\\data\\.\\SQLSight", "C:\\data\\SQLSight"],
    ["C:\\data\\x\\..\\SQLSight", "C:\\data\\SQLSight"],
    ["C:\\", "C:\\"],
    ["C:\\.", "C:\\"],
    ["C:\\Users\\Jos\u00e9\\My Docs", "C:\\Users\\Jos\u00e9\\My Docs"],
    ["C:\\a b\\c.d", "C:\\a b\\c.d"],
  ])("%s", (input, expected) => {
    expect(norm(input)).toBe(expected);
  });

  it("reports a UNC path as network", () => {
    const r = normalizeWindowsPath("\\\\server\\share\\dir\\..\\file");
    expect(r).toEqual({ ok: true, path: "\\\\server\\share\\file", root: "\\\\server\\share\\", isUnc: true });
  });

  it("reports a drive path as not network", () => {
    const r = normalizeWindowsPath("D:\\x");
    expect(r.ok && r.isUnc).toBe(false);
  });
});

describe("normalizeWindowsPath: rejects (fails safe)", () => {
  it.each([
    ["empty", "", "empty"],
    ["relative", "data\\x", "not_absolute"],
    ["dot relative", ".\\data", "not_absolute"],
    ["rooted without drive", "\\data", "not_absolute"],
    ["drive relative", "C:data", "not_absolute"],
    ["device prefix", "\\\\?\\C:\\x", "device_prefix"],
    ["device namespace", "\\\\.\\PhysicalDrive0", "device_prefix"],
    ["parent escape", "C:\\..", "escapes_root"],
    ["deep parent escape", "C:\\a\\..\\..\\b", "escapes_root"],
    ["NUL byte", "C:\\a\u0000b", "control_character"],
    ["newline", "C:\\a\nb", "control_character"],
    ["alternate data stream", "C:\\file.txt:hidden", "invalid_segment"],
    ["wildcard", "C:\\a*", "invalid_segment"],
    ["question mark", "C:\\a?", "invalid_segment"],
    ["pipe and angle brackets", "C:\\a|b<c>", "invalid_segment"],
    ["trailing dot", "C:\\folder.", "invalid_segment"],
    ["trailing space", "C:\\folder ", "invalid_segment"],
    ["three dots", "C:\\...\\x", "invalid_segment"],
    ["reserved CON", "C:\\CON", "reserved_name"],
    ["reserved with extension", "C:\\x\\nul.txt", "reserved_name"],
    ["reserved COM1", "C:\\com1", "reserved_name"],
    ["reserved lowercase LPT9", "C:\\lpt9.log", "reserved_name"],
    ["UNC without share", "\\\\server", "invalid_segment"],
    ["UNC with bad share", "\\\\server\\sh*re\\x", "invalid_segment"],
  ])("%s", (_name, input, expected) => {
    expect(problem(input)).toBe(expected);
  });

  it("rejects an over-long path", () => {
    expect(problem(`C:\\${"a\\".repeat(3000)}`)).toBe("too_long");
  });

  it("allows names that only look like reserved ones", () => {
    expect(problem("C:\\console")).toBe("ok");
    expect(problem("C:\\com10")).toBe("ok");
    expect(problem("C:\\nullable.txt")).toBe("ok");
  });

  it("never throws on odd input", () => {
    for (const s of ["\\", "\\\\", "\\\\\\", "C:", "C:\\\\\\", "/", "//", "\u{1F600}", "C:\\\u{1F600}"]) {
      expect(() => normalizeWindowsPath(s)).not.toThrow();
    }
  });
});

describe("isInside", () => {
  it("is true for the folder itself and for children, ignoring case", () => {
    expect(isInside("C:\\Data", "C:\\Data")).toBe(true);
    expect(isInside("C:\\Data", "c:\\data\\x\\y")).toBe(true);
    expect(isInside("C:\\", "C:\\anything")).toBe(true);
  });

  it("is false for siblings that share a prefix and for other roots", () => {
    expect(isInside("C:\\Data", "C:\\Data2")).toBe(false);
    expect(isInside("C:\\Data", "C:\\Dat")).toBe(false);
    expect(isInside("C:\\Data", "D:\\Data")).toBe(false);
    expect(isInside("C:\\Data\\x", "C:\\Data")).toBe(false);
  });
});

describe("joinWithin", () => {
  it("joins a relative path under the root", () => {
    const r = joinWithin("C:\\Data", "autosave\\untitled\\a.sql");
    expect(r.ok && r.path).toBe("C:\\Data\\autosave\\untitled\\a.sql");
  });

  it("accepts forward slashes and harmless dot segments", () => {
    const r = joinWithin("C:\\Data", "a/./b/../c.sql");
    expect(r.ok && r.path).toBe("C:\\Data\\a\\c.sql");
  });

  it("rejects traversal out of the root, however it is written", () => {
    for (const bad of ["..\\x", "a\\..\\..\\x", "..", "a/../../b", "..\\Data2\\x"]) {
      const r = joinWithin("C:\\Data", bad);
      expect(r.ok).toBe(false);
    }
  });

  it("rejects absolute, rooted and drive-relative input", () => {
    for (const bad of ["C:\\other", "D:\\x", "\\x", "/x", "C:x", "\\\\server\\share\\x"]) {
      const r = joinWithin("C:\\Data", bad);
      expect(!r.ok && r.problem).toBe("outside_root");
    }
  });

  it("rejects invalid names inside the relative part", () => {
    expect(joinWithin("C:\\Data", "a\\CON").ok).toBe(false);
    expect(joinWithin("C:\\Data", "a\\b:stream").ok).toBe(false);
  });

  it("works for a drive root", () => {
    const r = joinWithin("C:\\", "x\\y");
    expect(r.ok && r.path).toBe("C:\\x\\y");
  });
});

describe("parentOf", () => {
  it("returns the folder part", () => {
    expect(parentOf("C:\\a\\b")).toBe("C:\\a");
    expect(parentOf("C:\\a")).toBe("C:\\");
    expect(parentOf("C:\\")).toBe("C:\\");
    expect(parentOf("\\\\s\\sh\\x")).toBe("\\\\s\\sh");
  });
});
