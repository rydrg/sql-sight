import { describe, expect, it } from "vitest";
import { significantTokens, tokenize } from "../../../src/core/sql/tokenizer";

const kinds = (sql: string): string[] => tokenize(sql).map((t) => t.kind);
const texts = (sql: string): string[] => significantTokens(tokenize(sql)).map((t) => t.text);

describe("tokenize", () => {
  it("round-trips the input exactly", () => {
    const sql = "select a, 'x''y' /* c */ from t -- end\nwhere b = :p1";
    expect(tokenize(sql).map((t) => t.text).join("")).toBe(sql);
  });

  it("keeps a doubled quote inside one string", () => {
    expect(texts("select 'it''s' from dual")).toEqual(["select", "'it''s'", "from", "dual"]);
  });

  it("treats keywords inside strings and comments as non-code", () => {
    expect(texts("select 'delete' /* drop */ -- insert\nfrom dual")).toEqual(["select", "'delete'", "from", "dual"]);
  });

  it("reads q-quoted strings with bracket and plain delimiters", () => {
    expect(texts("select q'[it's; ok]' from dual")).toContain("q'[it's; ok]'");
    expect(texts("select q'!a;b!' from dual")).toContain("q'!a;b!'");
    expect(texts("select nq'{x}' from dual")).toContain("nq'{x}'");
  });

  it("tells a hint from a comment", () => {
    expect(kinds("/*+ index(t) */")).toEqual(["hint"]);
    expect(kinds("/* note */")).toEqual(["block_comment"]);
  });

  it("recognises bind variables and keeps := as punctuation", () => {
    expect(kinds(":name")).toEqual(["bind"]);
    expect(kinds(":1")).toEqual(["bind"]);
    expect(kinds(":=")).toEqual(["punct", "punct"]);
  });

  it("recognises numbers, including decimals and exponents", () => {
    expect(kinds("1 1.5 .5 1e10 2.5E-3")).toEqual(["number", "whitespace", "number", "whitespace", "number", "whitespace", "number", "whitespace", "number"]);
  });

  it("reads quoted identifiers", () => {
    expect(kinds('"BEGIN"')).toEqual(["quoted_identifier"]);
  });

  it("marks unterminated strings, comments and quoted names", () => {
    expect(kinds("select 'abc")).toContain("unterminated");
    expect(kinds("select /* abc")).toContain("unterminated");
    expect(kinds('select "abc')).toContain("unterminated");
    expect(kinds("select q'[abc")).toContain("unterminated");
  });

  it("marks unsupported characters as unknown (fail safe)", () => {
    expect(kinds("select\u00a01")).toContain("unknown"); // non-breaking space
    expect(kinds("select\u200b1")).toContain("unknown"); // zero-width space
    expect(kinds("select\u202e1")).toContain("unknown"); // bidirectional override
    expect(kinds("select\u00001")).toContain("unknown"); // NUL
  });

  it("handles an astral character as one unknown token", () => {
    const unknown = tokenize("select \u{1F600}").filter((t) => t.kind === "unknown");
    expect(unknown).toHaveLength(1);
    expect(unknown[0]?.text).toBe("\u{1F600}");
  });

  it("does not hang or throw on odd input", () => {
    for (const s of ["", "'", '"', "/*", "--", "q'", ":", "\\", "((((", "\u0000\u0000"]) {
      expect(() => tokenize(s)).not.toThrow();
    }
  });
});
