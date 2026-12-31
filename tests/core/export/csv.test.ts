import { describe, expect, it } from "vitest";
import type { QueryResult } from "../../../src/core/bip/rowset";
import { neutralizeFormula, toCsv } from "../../../src/core/export/csv";

const result = (columns: string[], rows: (string | null)[][]): QueryResult => ({ columns, rows, truncated: false });

describe("neutralizeFormula", () => {
  it.each(["=1+1", "+cmd", "-cmd", "@SUM(A1)", "\tx", "\rx", "=HYPERLINK(\"http://x\")", "-5+3", "+1;2"])(
    "prefixes %j",
    (v) => {
      expect(neutralizeFormula(v)).toBe(`'${v}`);
    },
  );
  it.each(["-5", "+3.2", "-.5", "1e5", "-1E-3", "abc", "a=b", "", "x-y", "@"])("keeps %j", (v) => {
    expect(neutralizeFormula(v)).toBe(v === "@" ? "'@" : v);
  });
});

describe("toCsv", () => {
  it("writes header and rows with CRLF and a final line ending", () => {
    expect(toCsv(result(["A", "B"], [["1", "x"], ["2", "y"]]))).toBe("A,B\r\n1,x\r\n2,y\r\n");
  });
  it("writes nulls as empty and keeps empty strings empty", () => {
    expect(toCsv(result(["A", "B"], [[null, ""]]))).toBe("A,B\r\n,\r\n");
  });
  it("quotes commas, quotes, line breaks and edge spaces", () => {
    expect(toCsv(result(["A"], [["a,b"], ['say "hi"'], ["l1\nl2"], ["l1\r\nl2"], [" pad"]]))).toBe(
      'A\r\n"a,b"\r\n"say ""hi"""\r\n"l1\nl2"\r\n"l1\r\nl2"\r\n" pad"\r\n',
    );
  });
  it("uses the chosen delimiter and quotes only when it appears", () => {
    expect(toCsv(result(["A", "B"], [["a,b", "c;d"]]), { delimiter: ";" })).toBe('A;B\r\na,b;"c;d"\r\n');
    expect(toCsv(result(["A", "B"], [["a\tb", "c"]]), { delimiter: "\t" })).toBe('A\tB\r\n"a\tb"\tc\r\n');
  });
  it("neutralizes formulas in headers and cells, then quotes if needed", () => {
    expect(toCsv(result(["=H"], [["=1+1,2"], ["-7"]]))).toBe("'=H\r\n\"'=1+1,2\"\r\n-7\r\n");
  });
  it("supports LF endings and a byte order mark", () => {
    expect(toCsv(result(["A"], [["1"]]), { lineEnding: "\n", bom: true })).toBe("\uFEFFA\n1\n");
  });
  it("writes only the header for an empty result", () => {
    expect(toCsv(result([], []))).toBe("\r\n");
    expect(toCsv(result(["A"], []))).toBe("A\r\n");
  });
  it("keeps duplicate column names and non-ASCII text", () => {
    expect(toCsv(result(["N", "N"], [["é", "日本"]]))).toBe("N,N\r\né,日本\r\n");
  });
  it("refuses an unsupported delimiter", () => {
    expect(() => toCsv(result(["A"], []), { delimiter: "x" as never })).toThrow(RangeError);
  });
});
