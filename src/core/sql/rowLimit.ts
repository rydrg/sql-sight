import { significantTokens, tokenize } from "./tokenizer";

export interface RowLimitResult {
  /** The SQL to send. */
  readonly sql: string;
  /**
   * True when the database gets the limit. False when the query has its own FETCH that cannot be compared
   * with it (a percentage, a bind or an expression). The app then cuts the rows after they arrive.
   */
  readonly limited: boolean;
  /** Rows to read back at most (cap plus one, so truncation can be detected). */
  readonly fetchRows: number;
}

/**
 * Enforce the row limit in the database.
 *
 * - No row clause, or only `OFFSET n ROWS`: `FETCH FIRST n+1 ROWS ONLY` is added on its own line. The new line
 *   keeps a trailing `--` comment from swallowing the clause.
 * - Its own `FETCH FIRST <number> ROWS`: a number above the limit is lowered to it.
 *
 * Wrapping the query in a subquery is not used: it fails when column names repeat.
 *
 * The input must already have passed the SELECT-only validator.
 */
export function applyRowLimit(sql: string, maxRows: number): RowLimitResult {
  if (!Number.isSafeInteger(maxRows) || maxRows < 1) {
    throw new RangeError("maxRows must be a positive integer");
  }
  const fetchRows = maxRows + 1;
  const tokens = [...significantTokens(tokenize(sql))];

  let depth = 0;
  for (const [i, t] of tokens.entries()) {
    if (t.kind === "punct" && t.text === "(") depth += 1;
    else if (t.kind === "punct" && t.text === ")") depth -= 1;
    else if (depth === 0 && t.kind === "identifier" && t.text.toUpperCase() === "FETCH") {
      const word = (at: number): string => tokens[at]?.text.toUpperCase() ?? "";
      if (word(i + 1) !== "FIRST" && word(i + 1) !== "NEXT") continue;
      // FETCH FIRST ROW ONLY: one row.
      if (word(i + 2) === "ROW" || word(i + 2) === "ROWS") return { sql, limited: true, fetchRows };
      const count = tokens[i + 2];
      if (count === undefined || !/^\d+$/.test(count.text) || (word(i + 3) !== "ROW" && word(i + 3) !== "ROWS")) return { sql, limited: false, fetchRows };
      if (Number(count.text) <= fetchRows) return { sql, limited: true, fetchRows };
      return { sql: `${sql.slice(0, count.start)}${String(fetchRows)}${sql.slice(count.start + count.text.length)}`, limited: true, fetchRows };
    }
  }
  return { sql: `${sql.trimEnd()}\nFETCH FIRST ${String(fetchRows)} ROWS ONLY`, limited: true, fetchRows };
}
