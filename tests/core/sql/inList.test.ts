import { describe, expect, it } from "vitest";
import { buildInList, MAX_IN_LIST_ITEMS } from "../../../src/core/sql/inList";

describe("buildInList", () => {
  it("quotes text values and keeps their order", () => {
    expect(buildInList("A1\nB2\nC3")).toEqual({ ok: true, text: "('A1', 'B2', 'C3')", count: 3, duplicates: 0 });
  });
  it("leaves plain numbers unquoted", () => {
    expect(buildInList("1\n22\n-3\n4.5")).toMatchObject({ ok: true, text: "(1, 22, -3, 4.5)" });
  });
  it("quotes everything when any value is not a plain number, or has a leading zero", () => {
    expect(buildInList("1, 2, x")).toMatchObject({ text: "('1', '2', 'x')" });
    expect(buildInList("007\n8")).toMatchObject({ text: "('007', '8')" });
    expect(buildInList("1234567890123456")).toMatchObject({ text: "('1234567890123456')" });
  });
  it("splits on lines, tabs, commas and semicolons, but not spaces", () => {
    expect(buildInList("Mary Smith, John\tAnn;Bo\r\nCy")).toMatchObject({ text: "('Mary Smith', 'John', 'Ann', 'Bo', 'Cy')" });
  });
  it("drops blanks and repeated values and says how many it dropped", () => {
    expect(buildInList("a\n\n a \nb\na")).toEqual({ ok: true, text: "('a', 'b')", count: 2, duplicates: 2 });
  });
  it("removes quotes the values already had", () => {
    expect(buildInList("'A', 'B'\n\"C\"")).toMatchObject({ text: "('A', 'B', 'C')" });
  });
  it("doubles quotes inside a value, so it cannot end its string early", () => {
    const r = buildInList("O'Brien\n'); DROP TABLE x; --");
    expect(r).toMatchObject({ ok: true });
    expect(r.ok && r.text).toBe("('O''Brien', ''')', 'DROP TABLE x', '--')");
  });
  it("keeps a value with a quote safe even when it looks like SQL", () => {
    const r = buildInList("x' OR '1'='1");
    expect(r.ok && r.text).toBe("('x'' OR ''1''=''1')");
  });
  it("refuses empty input", () => {
    for (const empty of ["", "  \n\t ", ",,;"]) expect(buildInList(empty).ok).toBe(false);
  });
  it("refuses more than the Oracle limit", () => {
    const many = Array.from({ length: MAX_IN_LIST_ITEMS + 1 }, (_, i) => `v${String(i)}`).join("\n");
    const r = buildInList(many);
    expect(r.ok).toBe(false);
    expect(buildInList(many.split("\n").slice(0, MAX_IN_LIST_ITEMS).join("\n")).ok).toBe(true);
  });
  it("refuses a value with a null character", () => {
    expect(buildInList("a\0b").ok).toBe(false);
  });
});
