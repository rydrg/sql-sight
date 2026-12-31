/**
 * What the results grid shows: which rows (filter), in what order (sort), how
 * wide each column is, the text a copy puts on the clipboard, and the labels and
 * default file names for exports. All pure, so each rule is tested on its own.
 */

import { neutralizeFormula } from "../../core/export/csv";
import { formatCount } from "./format";
import type { Cell, QueryResult } from "../../core/bip/rowset";

export type SortDirection = "asc" | "desc";
export interface SortState {
  readonly column: number;
  readonly direction: SortDirection;
}

/** The person's view of one result: kept per tab, and reset when a new result arrives. */
export interface GridView {
  readonly resultId: string;
  readonly filter: string;
  readonly sort: SortState | null;
}

export function freshView(resultId: string): GridView {
  return { resultId, filter: "", sort: null };
}

/** Clicking a header cycles that column: ascending, descending, then unsorted. */
export function nextSort(current: SortState | null, column: number): SortState | null {
  if (current === null || current.column !== column) return { column, direction: "asc" };
  return current.direction === "asc" ? { column, direction: "desc" } : null;
}

/** Positions of the rows that contain `filter` in any cell, ignoring case. An empty filter keeps every row. */
export function filterRows(rows: readonly (readonly Cell[])[], filter: string): number[] {
  const needle = filter.trim().toLowerCase();
  const all = rows.map((_row, i) => i);
  if (needle === "") return all;
  return all.filter((i) => rows[i]?.some((cell) => cell !== null && cell.toLowerCase().includes(needle)) === true);
}

const NUMBER = /^-?\d+(?:\.\d+)?$/;
const collator = new Intl.Collator(undefined, { sensitivity: "base" });

/** Order `positions` by one column. Numbers sort as numbers when the whole column is numeric; empty (NULL) cells always go last. */
export function sortRows(rows: readonly (readonly Cell[])[], positions: readonly number[], sort: SortState): number[] {
  const cell = (i: number): Cell => rows[i]?.[sort.column] ?? null;
  const numeric = positions.every((i) => {
    const c = cell(i);
    return c === null || NUMBER.test(c);
  });
  const sign = sort.direction === "asc" ? 1 : -1;
  return [...positions].sort((a, b) => {
    const x = cell(a);
    const y = cell(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return sign * (numeric ? Number(x) - Number(y) : collator.compare(x, y));
  });
}

/** The rows to show, in order. */
export function visibleOrder(result: QueryResult, view: Pick<GridView, "filter" | "sort">): number[] {
  const filtered = filterRows(result.rows, view.filter);
  return view.sort === null ? filtered : sortRows(result.rows, filtered, view.sort);
}

export const MIN_COLUMN_PX = 90;
export const MAX_COLUMN_PX = 420;
const CHARACTER_PX = 7.5;
const CELL_PADDING_PX = 28;
const SAMPLE_ROWS = 200;

/** A width for each column, from its header and the longest of the first rows. */
export function columnWidths(result: QueryResult): number[] {
  return result.columns.map((name, column) => {
    let longest = name.length + 3; // room for the sort arrow
    for (const row of result.rows.slice(0, SAMPLE_ROWS)) longest = Math.max(longest, Math.min(row[column]?.length ?? 4, 80));
    return Math.min(MAX_COLUMN_PX, Math.max(MIN_COLUMN_PX, Math.round(longest * CHARACTER_PX + CELL_PADDING_PX)));
  });
}

/** Excel runs a pasted cell that starts like a formula, so it gets the same protection as in a CSV file. */
function tsvField(raw: string): string {
  const value = neutralizeFormula(raw);
  return /[\t\r\n"]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Tab-separated text for the clipboard (pastes into Excel as cells), header first. NULL is empty. */
export function toTsv(result: QueryResult, order: readonly number[]): string {
  const lines = [result.columns.map(tsvField).join("\t")];
  for (const i of order) lines.push((result.rows[i] ?? []).map((cell) => (cell === null ? "" : tsvField(cell))).join("\t"));
  return lines.join("\r\n");
}

/** One cell's text for the clipboard, exactly as it is. */
export function cellText(result: QueryResult, row: number, column: number): string {
  return result.rows[row]?.[column] ?? "";
}

export function rowCountText(count: number): string {
  return `${formatCount(count)} ${count === 1 ? "row" : "rows"}`;
}

export interface ExportLabels {
  /** The main button: the current view. */
  readonly view: (format: "CSV" | "XLSX") => string;
  /** The second button, shown only when the view differs from the whole result. */
  readonly all: string | null;
  /** True when the main button exports the current view rather than the whole result. */
  readonly usesView: boolean;
}

/** Button texts that say what each export contains. */
export function exportLabels(view: Pick<GridView, "filter" | "sort">, shown: number, total: number): ExportLabels {
  const filtered = view.filter.trim() !== "";
  const sorted = view.sort !== null;
  if (!filtered && !sorted) return { view: (format) => `Export ${format}`, all: null, usesView: false };
  const suffix = filtered ? ` (filtered: ${rowCountText(shown)})` : " (sorted)";
  return { view: (format) => `Export ${format}${suffix}`, all: `Export all ${rowCountText(total)}`, usesView: true };
}
