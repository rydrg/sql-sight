/**
 * Finds the statements in the text of a tab, and picks the one to run. Pure logic on top of the SQL tokenizer,
 * so a semicolon or a SELECT inside a string or a comment never counts.
 *
 * A statement ends at a semicolon. It also ends where a new query starts that cannot be a part of it: a SELECT
 * outside parentheses that does not follow UNION, INTERSECT, MINUS or EXCEPT, or a WITH that names a subquery.
 * A blank line does not end a statement, because many queries have them.
 *
 * This only chooses. The SELECT-only validator checks what was chosen, and still refuses every semicolon.
 */

import { significantTokens, tokenize } from "./tokenizer";
import type { Token } from "./tokenizer";

/** Where a statement is in the text. The semicolon after it is not included. */
export interface StatementRange {
  readonly start: number;
  readonly end: number;
}

/** What one run sends. */
export interface RunQuery {
  readonly sql: string;
  /** Which part of the tab this is, for the person to see. Null when it is the whole tab. */
  readonly label: string | null;
}

/** A SELECT after one of these belongs to the query before it. ALL and DISTINCT can follow UNION. */
const JOINS_QUERIES = new Set(["UNION", "INTERSECT", "MINUS", "EXCEPT", "ALL", "DISTINCT"]);

const word = (t: Token | undefined): string => (t?.kind === "identifier" ? t.text.toUpperCase() : "");
const isPunct = (t: Token | undefined, text: string): boolean => t?.kind === "punct" && t.text === text;

/** Does the query that `code[i]` starts stand on its own? `hasSelect`: the statement so far has its SELECT. */
function startsNewQuery(code: readonly Token[], i: number, hasSelect: boolean): boolean {
  if (!hasSelect) return false;
  const before = code[i - 1];
  if (word(code[i]) === "SELECT") return !JOINS_QUERIES.has(word(before)) && !isPunct(before, ".");
  // WITH name AS (...), or WITH name (columns) AS (...). Not START WITH, and not WITH TIES.
  const name = code[i + 1];
  return word(code[i]) === "WITH" && word(before) !== "START" && (name?.kind === "identifier" || name?.kind === "quoted_identifier") && (word(code[i + 2]) === "AS" || isPunct(code[i + 2], "("));
}

export function splitStatements(text: string): StatementRange[] {
  const tokens = tokenize(text);
  const code = significantTokens(tokens);
  const found: StatementRange[] = [];
  let open: { readonly start: number; end: number; hasSelect: boolean } | null = null;
  let depth = 0;
  let at = 0;
  // A comment on a line of its own belongs to the statement below it. One at the end of a line belongs to that line.
  let newLine = true;
  let commentStart: number | null = null;
  const close = (): void => {
    if (open !== null) found.push({ start: open.start, end: open.end });
    open = null;
    depth = 0;
  };
  for (const token of tokens) {
    if (token !== code[at]) {
      if (token.kind === "whitespace") newLine ||= /[\r\n]/.test(token.text);
      else if (newLine) commentStart ??= token.start;
      continue;
    }
    if (token.kind === "semicolon") close();
    else {
      if (depth === 0 && open !== null && startsNewQuery(code, at, (open as { hasSelect: boolean }).hasSelect)) close();
      open ??= { start: commentStart ?? token.start, end: token.end, hasSelect: false };
      open.end = token.end;
      if (depth === 0 && word(token) === "SELECT") open.hasSelect = true;
      if (isPunct(token, "(")) depth += 1;
      else if (isPunct(token, ")")) depth = Math.max(0, depth - 1);
    }
    at += 1;
    newLine = false;
    commentStart = null;
  }
  close();
  return found;
}

/**
 * The SQL to run. With text selected: the first statement in it, exactly as selected. With nothing selected: the
 * statement at the cursor. Between two statements, that is the one above the cursor.
 */
export function pickStatement(text: string, selection: StatementRange | null): RunQuery {
  const selected = selection === null ? "" : text.slice(selection.start, selection.end);
  if (selected.trim() !== "") {
    const inside = splitStatements(selected);
    const first = inside[0];
    return {
      sql: first === undefined ? selected.trim() : selected.slice(first.start, first.end),
      label: inside.length > 1 ? `Statement 1 of ${String(inside.length)} in the selection` : "Selected text",
    };
  }
  const all = splitStatements(text);
  const cursor = selection?.start ?? 0;
  // The ranges are in order, so this counts the ones that start at or before the cursor.
  const index = Math.max(0, all.filter((s) => s.start <= cursor).length - 1);
  const chosen = all[index];
  // Nothing but comments: the validator says what is missing.
  if (chosen === undefined) return { sql: text, label: null };
  return { sql: text.slice(chosen.start, chosen.end), label: all.length > 1 ? `Statement ${String(index + 1)} of ${String(all.length)}` : null };
}
