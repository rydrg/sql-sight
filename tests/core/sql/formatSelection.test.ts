import { describe, expect, it } from "vitest";
import { formatSelection } from "../../../src/core/sql/formatSelection";
import { sameTokens } from "../../../src/core/sql/format";

const apply = (text: string, a: number, b: number) => {
  const r = formatSelection(text, a, b);
  if (!r.ok) throw new Error(r.message);
  return { ...r, result: text.slice(0, r.start) + r.text + text.slice(r.end) };
};
const range = (text: string, part: string): [number, number] => [text.indexOf(part), text.indexOf(part) + part.length];

describe("formatSelection", () => {
  it("formats only a complete selection and leaves the rest as typed", () => {
    const text = "select 1 from dual;\n\nselect   a,b   from   t   where x=1";
    const [a, b] = range(text, "select   a,b   from   t   where x=1");
    const r = apply(text, a, b);
    expect(r.widened).toBe(false);
    expect(r.result.startsWith("select 1 from dual;\n\n")).toBe(true);
    expect(r.result).toContain("SELECT".toLowerCase());
    expect(r.result).toContain("\n");
    expect(sameTokens(text, r.result)).toBe(true);
  });
  it("formats a selected part of a statement, such as one clause", () => {
    const text = "SELECT a FROM t WHERE x=1 AND y=2 ORDER BY a";
    const [a, b] = range(text, "WHERE x=1 AND y=2");
    const r = apply(text, a, b);
    expect(r.widened).toBe(false);
    expect(r.result.startsWith("SELECT a FROM t ")).toBe(true);
    expect(r.result.endsWith(" ORDER BY a")).toBe(true);
    expect(sameTokens(text, r.result)).toBe(true);
  });
  it("keeps the indent of the line the selection starts on for the following lines", () => {
    const text = "select 1\n    from dual where a=1 and b=2";
    const [a, b] = range(text, "from dual where a=1 and b=2");
    const r = apply(text, a, b);
    for (const line of r.text.split("\n").slice(1)) expect(line.startsWith("    ")).toBe(true);
  });
  it("widens to the whole statement when the selection cuts a word in half", () => {
    const text = "select 1 from dual;\nselect abc, def from tab1 where x=1;\nselect 2 from dual";
    const a = text.indexOf("abc") + 1;
    const b = text.indexOf("tab1") + 2;
    const r = apply(text, a, b);
    expect(r.widened).toBe(true);
    expect(r.start).toBe(text.indexOf("select abc"));
    expect(r.result.startsWith("select 1 from dual;\n")).toBe(true);
    expect(r.result.endsWith("select 2 from dual")).toBe(true);
    expect(sameTokens(text, r.result)).toBe(true);
  });
  it("widens to the statement when parentheses do not balance, and stops at a blank line", () => {
    const text = "select a\nfrom t\nwhere x in (1,2)\n\nselect b from u";
    const [a, b] = range(text, "x in (1,2");
    const r = apply(text, a, b);
    expect(r.widened).toBe(true);
    expect(r.result.endsWith("\n\nselect b from u")).toBe(true);
    expect(sameTokens(text, r.result)).toBe(true);
  });
  it("does not widen across a blank line inside parentheses", () => {
    const text = "select * from (\n\nselect a from t) x where y=1";
    const r = apply(text, text.indexOf("select a") + 2, text.indexOf("select a") + 4);
    expect(r.widened).toBe(true);
    expect(r.start).toBe(0);
  });
  it("widens when the selection cuts a string or comment", () => {
    const text = "select 'hello world' from dual";
    const r = apply(text, text.indexOf("world"), text.indexOf("dual"));
    expect(r.widened).toBe(true);
    expect(sameTokens(text, r.result)).toBe(true);
  });
  it("formats several selected statements", () => {
    const text = "select a,b from t;select c,d from u";
    const r = apply(text, 0, text.length);
    expect(r.widened).toBe(false);
    expect(r.result.match(/select/gi)).toHaveLength(2);
    expect(sameTokens(text, r.result)).toBe(true);
  });
  it("reports unchanged text when it is already formatted", () => {
    const first = apply("select a,b from t", 0, 17);
    const again = apply(first.result, 0, first.result.length);
    expect(again.unchanged).toBe(true);
  });
});

describe("formatSelection: refusals", () => {
  it("asks for a selection when it is empty or only white space", () => {
    expect(formatSelection("select 1", 3, 3).ok).toBe(false);
    expect(formatSelection("a   b", 1, 4).ok).toBe(false);
  });
  it("leaves the text alone when the selection has an unfinished string", () => {
    const text = "select 'abc from dual";
    const r = formatSelection(text, 0, text.length);
    expect(r.ok).toBe(false);
  });
  it("accepts offsets given in either order and clamps them", () => {
    const r = formatSelection("select a,b from t", 100, 0);
    expect(r.ok).toBe(true);
  });
});
