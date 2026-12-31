import { err, ok } from "./errors";
import type { Result } from "./errors";
import { readXml } from "./xmlSafe";

/** One cell: text, or null for an empty element (Oracle treats '' as NULL). */
export type Cell = string | null;

export interface QueryResult {
  /** Column names in select-list order. Repeated names are kept. Empty when there are no rows. */
  readonly columns: readonly string[];
  readonly rows: readonly (readonly Cell[])[];
  /** True when more rows existed than the row limit allows. */
  readonly truncated: boolean;
}

export interface RowsetOptions {
  /** Maximum rows to keep. One extra row is read to detect truncation. */
  readonly maxRows: number;
  /** Element name of a row. */
  readonly rowTag?: string;
}

/** Guards memory and the parser against a hostile or broken response. Oracle allows 1000 select-list columns. */
const MAX_COLUMNS = 1000;
/** An ISO 8601 date-time with an offset, as the data model prints dates (2026-01-31T00:00:00.000+00:00). */
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[+-]\d{2}:\d{2}|Z)$/;

/**
 * The data model prints a NULL date as the text "null". In a column where every
 * other value is an ISO date-time, that text is turned back into NULL. In any
 * other column the text is kept, because the string 'null' is a legitimate value.
 */
function restoreNullDates(columnCount: number, rows: Cell[][]): void {
  for (let c = 0; c < columnCount; c += 1) {
    let literalNulls = 0;
    let dates = 0;
    let allOthersDates = true;
    for (const row of rows) {
      const v = row[c];
      if (v === null || v === undefined) continue;
      if (v === "null") literalNulls += 1;
      else if (ISO_DATE_TIME.test(v)) dates += 1;
      else {
        allOthersDates = false;
        break;
      }
    }
    // At least one real date is needed as proof; a column of only "null" text stays as it is.
    if (literalNulls > 0 && dates > 0 && allOthersDates) {
      for (const row of rows) if (row[c] === "null") row[c] = null;
    }
  }
}

/**
 * Parse the decoded report XML: a ROWSET root, optional echo elements for the
 * parameters (skipped), then one ROW per row with one child element per column.
 * Columns are read by position, so repeated column names stay separate.
 */
export function parseRowset(xml: string, options: RowsetOptions): Result<QueryResult> {
  if (!Number.isSafeInteger(options.maxRows) || options.maxRows < 0) {
    return err({ kind: "config", message: "The row limit is not valid." });
  }
  const rowTag = options.rowTag ?? "ROW";
  const columns: string[] = [];
  const rows: Cell[][] = [];
  // State lives in an object (not loose variables) so the callbacks below can update it.
  const st = { truncated: false, rootSeen: false, rootOk: false, structureError: false, sawNullText: false };
  let depth = 0;
  let skipDepth = 0; // > 0 while inside a skipped subtree
  let rowActive = false;
  let cellActive = false;
  let cellText = "";
  let current: Cell[] = [];
  let firstRow = true;

  const outcome = readXml(
    xml,
    {
      onOpen: (name) => {
        depth += 1;
        if (skipDepth > 0) {
          skipDepth += 1;
          return;
        }
        if (depth === 1) {
          st.rootSeen = true;
          st.rootOk = name === "ROWSET";
          return;
        }
        if (depth === 2) {
          if (name === rowTag) {
            rowActive = true;
            current = [];
          } else {
            skipDepth = 1; // an echo element such as QUERY1; its close tag ends the skip
          }
          return;
        }
        if (depth === 3 && rowActive) {
          cellActive = true;
          cellText = "";
          if (firstRow) {
            if (columns.length >= MAX_COLUMNS) st.structureError = true;
            else columns.push(name);
          }
          return;
        }
        st.structureError = true; // nested markup inside a value is not expected
      },
      onText: (t) => {
        if (cellActive && skipDepth === 0) cellText += t;
      },
      onClose: () => {
        if (skipDepth > 0) {
          skipDepth -= 1;
          depth -= 1;
          return;
        }
        if (depth === 3 && cellActive) {
          if (cellText === "null") st.sawNullText = true;
          current.push(cellText === "" ? null : cellText);
          cellActive = false;
        } else if (depth === 2 && rowActive) {
          rowActive = false;
          firstRow = false;
          if (current.length !== columns.length) st.structureError = true;
          if (!st.structureError) {
            if (rows.length >= options.maxRows) st.truncated = true;
            else rows.push(current);
          }
        }
        depth -= 1;
      },
    },
    () => st.structureError || st.truncated,
  );

  if (st.structureError) return err({ kind: "invalid_response", message: "BI Publisher sent a result that SQL Sight cannot read." });
  if (!outcome.ok && !(outcome.reason === "stopped" && st.truncated)) {
    return err({ kind: "invalid_response", message: "The report data could not be read as XML." });
  }
  if (!st.rootSeen || !st.rootOk) return err({ kind: "invalid_response", message: "BI Publisher sent a result that SQL Sight cannot read. Check the report setup." });

  // The repair pass reads every cell, so skip it unless the text "null" actually appeared.
  if (st.sawNullText) restoreNullDates(columns.length, rows);
  return ok({ columns, rows, truncated: st.truncated });
}
