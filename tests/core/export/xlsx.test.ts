import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { QueryResult } from "../../../src/core/bip/rowset";
import {
  columnLetters,
  columnWidths,
  dateColumnStyles,
  excelDate,
  escapeXmlText,
  isCanonicalNumber,
  MAX_XLSX_CELL_CHARS,
  safeSheetName,
  toXlsx,
} from "../../../src/core/export/xlsx";

const result = (columns: string[], rows: (string | null)[][]): QueryResult => ({ columns, rows, truncated: false });

function open(r: ReturnType<typeof toXlsx>): Record<string, string> {
  if (!r.ok) throw new Error(r.error.message);
  const out: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(unzipSync(r.bytes))) out[name] = strFromU8(bytes);
  return out;
}

describe("isCanonicalNumber", () => {
  it.each(["0", "7", "-7", "12.5", "-0.25", "123456789012345", "1234567890.12345"])("accepts %s", (v) => {
    expect(isCanonicalNumber(v)).toBe(true);
  });
  it.each(["00123", "01", "-0", "1.50", "1.", ".5", "+5", "1e5", "1,5", "1234567890123456", "0x1", " 1", "", "NaN", "Infinity"])(
    "keeps %j as text",
    (v) => {
      expect(isCanonicalNumber(v)).toBe(false);
    },
  );
});

describe("helpers", () => {
  it("names columns like a spreadsheet", () => {
    expect([0, 25, 26, 27, 701, 702, 16383].map(columnLetters)).toEqual(["A", "Z", "AA", "AB", "ZZ", "AAA", "XFD"]);
  });
  it("escapes XML and strips characters XML cannot hold", () => {
    expect(escapeXmlText('a&b<c>"d"\u0000\u0008e\uD800f')).toBe("a&amp;b&lt;c&gt;&quot;d&quot;ef");
    expect(escapeXmlText("tab\tline\nok 😀")).toBe("tab\tline\nok 😀");
  });
  it("cleans sheet names", () => {
    expect(safeSheetName("a/b:c*d?[e]\\f", "X")).toBe("a_b_c_d__e__f");
    expect(safeSheetName("x".repeat(40), "X")).toHaveLength(31);
    expect(safeSheetName("  ", "Results")).toBe("Results");
    expect(safeSheetName("'quoted'", "X")).toBe("quoted");
    expect(safeSheetName(undefined, "Results")).toBe("Results");
  });
});

describe("toXlsx", () => {
  it("produces a zip with the expected parts", () => {
    const files = open(toXlsx(result(["A"], [["1"]])));
    expect(Object.keys(files).sort()).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/_rels/workbook.xml.rels",
      "xl/styles.xml",
      "xl/workbook.xml",
      "xl/worksheets/sheet1.xml",
    ]);
    expect(files["xl/workbook.xml"]).toContain('name="Results"');
  });
  it("writes numbers as numbers and everything else as text", () => {
    const sheet = open(toXlsx(result(["Id", "Name"], [["00123", "Ann"], ["42", "-3.5"], ["1.50", null]])))["xl/worksheets/sheet1.xml"] ?? "";
    expect(sheet).toContain('<c r="A2" t="inlineStr"><is><t xml:space="preserve">00123</t></is></c>');
    expect(sheet).toContain('<c r="A3"><v>42</v></c>');
    expect(sheet).toContain('<c r="B3"><v>-3.5</v></c>');
    expect(sheet).toContain('<c r="A4" t="inlineStr"><is><t xml:space="preserve">1.50</t></is></c>');
    expect(sheet).not.toContain('r="B4"');
  });
  it("never writes a formula, and keeps formula-looking text as text", () => {
    const sheet = open(toXlsx(result(["=A"], [["=1+1"], ["@SUM(1)"], ["+cmd"]])))["xl/worksheets/sheet1.xml"] ?? "";
    expect(sheet).not.toContain("<f>");
    expect(sheet).not.toContain("<f ");
    expect(sheet).toContain('<t xml:space="preserve">=1+1</t>');
    expect(sheet).toContain('<t xml:space="preserve">=A</t>');
  });
  it("escapes markup in values and headers", () => {
    const sheet = open(toXlsx(result(["<h>"], [["</t><x/>&"]])))["xl/worksheets/sheet1.xml"] ?? "";
    expect(sheet).toContain("&lt;h&gt;");
    expect(sheet).toContain("&lt;/t&gt;&lt;x/&gt;&amp;");
    expect(sheet).not.toContain("<x/>");
  });
  it("styles and freezes the header row", () => {
    const sheet = open(toXlsx(result(["A"], [])))["xl/worksheets/sheet1.xml"] ?? "";
    expect(sheet).toContain('s="1"');
    expect(sheet).toContain('state="frozen"');
  });
  it("adds an Export info sheet only when asked, and escapes it", () => {
    expect(open(toXlsx(result(["A"], [])))["xl/worksheets/sheet2.xml"]).toBeUndefined();
    const files = open(toXlsx(result(["A"], []), { info: [["Environment", "PROD <x>"], ["Date", "2026-12-15"]] }));
    expect(files["xl/workbook.xml"]).toContain('name="Export info"');
    expect(files["xl/worksheets/sheet2.xml"]).toContain("PROD &lt;x&gt;");
    expect(files["[Content_Types].xml"]).toContain("sheet2.xml");
  });
  it("avoids a clash when the data sheet is called Export info", () => {
    const wb = open(toXlsx(result(["A"], []), { sheetName: "export info", info: [["a", "b"]] }))["xl/workbook.xml"] ?? "";
    expect(wb).toContain('name="export info"');
    expect(wb).toContain('name="Export info 2"');
  });
  it("handles an empty result and wide rows", () => {
    expect(toXlsx(result([], [])).ok).toBe(true);
    const wide = open(toXlsx(result(["a", "b", "c"], [["1", "2", "3"]])))["xl/worksheets/sheet1.xml"] ?? "";
    expect(wide).toContain('<c r="C2"><v>3</v></c>');
  });
  it("is repeatable", () => {
    const a = toXlsx(result(["A"], [["1"]]));
    const b = toXlsx(result(["A"], [["1"]]));
    expect(a.ok && b.ok && a.bytes.join(",") === b.bytes.join(",")).toBe(true);
  });
  it("refuses results Excel cannot hold, with typed errors", () => {
    const cols = Array.from({ length: 16_385 }, (_, i) => `c${String(i)}`);
    const tooWide = toXlsx(result(cols, []));
    expect(tooWide.ok || tooWide.error.code).toBe("too_many_columns");
    const rows = { columns: ["A"], rows: { length: 1_048_576 } as unknown as readonly (readonly string[])[], truncated: false };
    const tooTall = toXlsx(rows);
    expect(tooTall.ok || tooTall.error.code).toBe("too_many_rows");
    const long = toXlsx(result(["A"], [["x".repeat(MAX_XLSX_CELL_CHARS + 1)]]));
    expect(long.ok || long.error.code).toBe("cell_too_long");
    expect(toXlsx(result(["A"], [["x".repeat(MAX_XLSX_CELL_CHARS)]])).ok).toBe(true);
  });
});

describe("dates", () => {
  it("turns the BI Publisher date format into an Excel serial number", () => {
    expect(excelDate("2026-12-30T00:00:00.000+00:00")).toEqual({ serial: "46386", hasTime: false });
    expect(excelDate("2026-12-30T12:00:00Z")).toEqual({ serial: "46386.5", hasTime: true });
    expect(excelDate("1900-03-01T00:00:00.000+00:00")?.serial).toBe("61");
    expect(excelDate("2000-01-01T06:00:00")?.serial).toBe("36526.25");
    expect(excelDate("4712-12-31T00:00:00.000+00:00")?.hasTime).toBe(false);
  });
  it.each(["2026-12-30", "2026-13-01T00:00:00", "2026-02-30T00:00:00", "1899-12-31T00:00:00", "2026-12-30T24:00:00", "2026-12-30 10:00:00", "x2026-12-30T00:00:00", "", "12345"])("leaves %j as it is", (v) => {
    expect(excelDate(v)).toBeNull();
  });
  it("styles a column as dates only when every filled value is a date", () => {
    const rows = [
      ["2026-12-30T00:00:00.000+00:00", "2026-12-30T00:00:00.000+00:00", "2026-12-30T01:02:03.000+00:00", "a"],
      [null, "2026-12-31T00:00:00.000+00:00", "2026-12-31T00:00:00.000+00:00", "2026-12-31T00:00:00.000+00:00"],
      ["", "", "", ""],
    ];
    expect(dateColumnStyles(4, rows)).toEqual([2, 2, 3, 0]);
    expect(dateColumnStyles(1, [[null], [""]])).toEqual([0]);
  });
  it("writes date cells as numbers with a date format and keeps other cells as before", () => {
    const files = open(toXlsx(result(["WHEN", "ID", "NOTE"], [["2026-12-30T00:00:00.000+00:00", "7", "2026-12-30"], ["2026-12-31T08:30:00.000+00:00", "8", "x"]])));
    const sheet = files["xl/worksheets/sheet1.xml"] ?? "";
    expect(sheet).toContain('<c r="A2" s="3"><v>46386</v></c>');
    expect(sheet).toContain('<c r="B2"><v>7</v></c>');
    expect(sheet).toContain('t="inlineStr"><is><t xml:space="preserve">2026-12-30</t>');
    expect(files["xl/styles.xml"]).toContain('formatCode="yyyy\\-mm\\-dd\\ hh:mm:ss"');
  });
  it("keeps a date-looking value as text when Excel cannot show it", () => {
    const files = open(toXlsx(result(["WHEN"], [["2026-12-30T00:00:00.000+00:00"], ["1500-01-01T00:00:00.000+00:00"]])));
    expect(files["xl/worksheets/sheet1.xml"]).not.toContain("<v>46386</v>");
  });
});

describe("column widths", () => {
  it("fits the longest value, with a minimum, a maximum, and room for dates", () => {
    const rows = [["1", "x".repeat(30), "2026-12-30T00:00:00.000+00:00", "y".repeat(500)]];
    const widths = columnWidths(["ID", "NAME", "WHEN", "LONG"], rows, [0, 0, 2, 0]);
    expect(widths[0]).toBe(8.43);
    expect(widths[1]).toBe(32);
    expect(widths[2]).toBe(12);
    expect(widths[3]).toBe(60);
  });
  it("is written before the data, and a datetime column is wide enough for date and time", () => {
    const sheet = open(toXlsx(result(["WHEN"], [["2026-12-30T10:05:00.000+00:00"]])))["xl/worksheets/sheet1.xml"] ?? "";
    expect(sheet.indexOf("<cols>")).toBeGreaterThan(-1);
    expect(sheet.indexOf("<cols>")).toBeLessThan(sheet.indexOf("<sheetData>"));
    expect(sheet).toContain('width="21.00"');
  });
});
