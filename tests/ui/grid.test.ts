import { describe, expect, it } from "vitest";
import type { QueryResult } from "../../src/core/bip/rowset";
import { cellText, columnWidths, exportLabels, filterRows, freshView, MAX_COLUMN_PX, MIN_COLUMN_PX, nextSort, rowCountText, sortRows, toTsv, visibleOrder } from "../../src/ui/logic/grid";

const result: QueryResult = {
  columns: ["ID", "NAME", "STATUS"],
  rows: [
    ["10", "Worker B", "ACTIVE"],
    ["9", "worker a", "SUSPENDED"],
    ["100", null, "ACTIVE"],
    ["2", "Worker C", null],
  ],
  truncated: false,
};

describe("filterRows", () => {
  it("keeps every row for an empty or blank filter", () => {
    expect(filterRows(result.rows, "")).toEqual([0, 1, 2, 3]);
    expect(filterRows(result.rows, "   ")).toEqual([0, 1, 2, 3]);
  });
  it("matches any cell, ignoring case and surrounding spaces", () => {
    expect(filterRows(result.rows, " WORKER A ")).toEqual([1]);
    expect(filterRows(result.rows, "active")).toEqual([0, 2]);
  });
  it("never matches a NULL cell, and can match nothing", () => {
    expect(filterRows(result.rows, "null")).toEqual([]);
  });
});

describe("sortRows", () => {
  const all = [0, 1, 2, 3];
  it("sorts a numeric column as numbers", () => {
    expect(sortRows(result.rows, all, { column: 0, direction: "asc" })).toEqual([3, 1, 0, 2]);
    expect(sortRows(result.rows, all, { column: 0, direction: "desc" })).toEqual([2, 0, 1, 3]);
  });
  it("sorts text ignoring case, with NULL last in both directions", () => {
    expect(sortRows(result.rows, all, { column: 1, direction: "asc" })).toEqual([1, 0, 3, 2]);
    expect(sortRows(result.rows, all, { column: 1, direction: "desc" })).toEqual([3, 0, 1, 2]);
  });
  it("is stable for equal values", () => {
    expect(sortRows(result.rows, all, { column: 2, direction: "asc" })).toEqual([0, 2, 1, 3]);
  });
  it("does not change the input", () => {
    const positions = [3, 2, 1, 0];
    sortRows(result.rows, positions, { column: 0, direction: "asc" });
    expect(positions).toEqual([3, 2, 1, 0]);
  });
  it("sorts a mixed column as text, not numbers", () => {
    const rows = [["10"], ["9"], ["x"]];
    expect(sortRows(rows, [0, 1, 2], { column: 0, direction: "asc" })).toEqual([0, 1, 2]);
  });
});

describe("visibleOrder", () => {
  it("filters first, then sorts what is left", () => {
    expect(visibleOrder(result, { filter: "active", sort: { column: 0, direction: "desc" } })).toEqual([2, 0]);
  });
});

describe("nextSort", () => {
  it("cycles ascending, descending, none, and restarts on another column", () => {
    const a = nextSort(null, 1);
    expect(a).toEqual({ column: 1, direction: "asc" });
    const d = nextSort(a, 1);
    expect(d).toEqual({ column: 1, direction: "desc" });
    expect(nextSort(d, 1)).toBeNull();
    expect(nextSort(d, 2)).toEqual({ column: 2, direction: "asc" });
  });
});

describe("columnWidths", () => {
  it("stays within the minimum and maximum", () => {
    const wide: QueryResult = { columns: ["A", "B"], rows: [["x", "y".repeat(500)]], truncated: false };
    const [a, b] = columnWidths(wide);
    expect(a).toBe(MIN_COLUMN_PX);
    expect(b).toBe(MAX_COLUMN_PX);
  });
  it("gives a column as many widths as the result has columns, even with no rows", () => {
    expect(columnWidths({ columns: ["A", "LONGER_COLUMN_NAME"], rows: [], truncated: false })).toHaveLength(2);
  });
});

describe("toTsv", () => {
  it("writes the header and the rows in the given order, with NULL as empty", () => {
    expect(toTsv(result, [2, 0])).toBe("ID\tNAME\tSTATUS\r\n100\t\tACTIVE\r\n10\tWorker B\tACTIVE");
  });
  it("quotes cells that hold tabs, line breaks or quotes", () => {
    const tricky: QueryResult = { columns: ["A"], rows: [["a\tb"], ['say "hi"'], ["l1\nl2"]], truncated: false };
    expect(toTsv(tricky, [0, 1, 2])).toBe('A\r\n"a\tb"\r\n"say ""hi"""\r\n"l1\nl2"');
  });
  it("protects Excel from formulas in the values and the names, and leaves numbers alone", () => {
    const risky = { columns: ["=A"], rows: [["=HYPERLINK(1)"], ["+1+1"], ["@x"], ["-5"], ["\tx"]], truncated: false };
    expect(toTsv(risky, [0, 1, 2, 3, 4])).toBe("'=A\r\n'=HYPERLINK(1)\r\n'+1+1\r\n'@x\r\n-5\r\n\"'\tx\"");
    expect(cellText(risky, 0, 0)).toBe("=HYPERLINK(1)");
  });
  it("is just the header for no rows", () => {
    expect(toTsv(result, [])).toBe("ID\tNAME\tSTATUS");
  });
});

describe("cellText", () => {
  it("returns the text, and empty for NULL or a position outside the result", () => {
    expect(cellText(result, 0, 1)).toBe("Worker B");
    expect(cellText(result, 2, 1)).toBe("");
    expect(cellText(result, 99, 0)).toBe("");
  });
});

describe("exportLabels", () => {
  const none = { filter: "", sort: null };
  it("keeps plain labels when the view is the whole result", () => {
    const l = exportLabels(none, 250, 250);
    expect(l.view("CSV")).toBe("Export CSV");
    expect(l.all).toBeNull();
    expect(l.usesView).toBe(false);
  });
  it("names the filtered count and offers the whole result", () => {
    const l = exportLabels({ filter: "Worker A", sort: null }, 1, 250);
    expect(l.view("CSV")).toBe("Export CSV (filtered: 1 row)");
    expect(l.view("XLSX")).toBe("Export XLSX (filtered: 1 row)");
    expect(l.all).toBe("Export all 250 rows");
    expect(l.usesView).toBe(true);
  });
  it("says sorted when only the order changed", () => {
    const l = exportLabels({ filter: "", sort: { column: 0, direction: "asc" } }, 250, 250);
    expect(l.view("CSV")).toBe("Export CSV (sorted)");
    expect(l.all).toBe("Export all 250 rows");
  });
  it("counts rows with the right word", () => {
    expect(rowCountText(1)).toBe("1 row");
    expect(rowCountText(0)).toBe("0 rows");
  });
});

describe("freshView", () => {
  it("starts unfiltered and unsorted", () => {
    expect(freshView("r1")).toEqual({ resultId: "r1", filter: "", sort: null });
  });
});
