/**
 * What to suggest at the cursor. Pure logic on top of the SQL tokenizer; it never
 * parses a whole query, only looks at the words around the cursor, so it also
 * works on half-written SQL.
 *
 * - Right after FROM, JOIN, or a comma in a FROM list: table names.
 * - After "alias." or "table.": the columns of that table.
 * - Anywhere else in code: the columns of the tables the query mentions.
 * - Inside a string or a comment: nothing.
 */

import { significantTokens, tokenize } from "./tokenizer";
import type { Token } from "./tokenizer";

export type CompletionContext =
  | { readonly kind: "table"; readonly prefix: string }
  | { readonly kind: "column"; readonly prefix: string; /** Upper-case alias or table name before the dot, or null when none was typed. */ readonly qualifier: string | null };

export interface TableReference {
  /** Upper-case table or view name, without a schema. */
  readonly table: string;
  /** Upper-case alias, or null. */
  readonly alias: string | null;
}

/** Words that can follow a table in FROM and are therefore never an alias. */
const NOT_ALIASES = new Set([
  "WHERE", "JOIN", "LEFT", "RIGHT", "FULL", "INNER", "OUTER", "CROSS", "NATURAL", "ON", "USING", "GROUP", "ORDER", "HAVING", "UNION", "MINUS", "INTERSECT",
  "CONNECT", "START", "FETCH", "OFFSET", "FOR", "SELECT", "SET", "WINDOW", "MODEL", "PIVOT", "UNPIVOT", "AS", "OF", "PARTITION", "VERSIONS", "SAMPLE",
]);

const CLAUSE_KEYWORDS = new Set(["SELECT", "FROM", "JOIN", "WHERE", "ON", "AND", "OR", "GROUP", "ORDER", "BY", "HAVING", "SET", "USING", "WHEN", "THEN", "ELSE", "CASE"]);

const upper = (t: Token): string => t.text.toUpperCase();
const isIdentifier = (t: Token | undefined): t is Token => t?.kind === "identifier";
const isPunct = (t: Token | undefined, text: string): boolean => t?.kind === "punct" && t.text === text;
const isWord = (t: Token | undefined, word: string): boolean => isIdentifier(t) && upper(t) === word;

/** The tables and aliases the text mentions after FROM or JOIN. Subqueries in FROM are skipped. */
export function referencedTables(text: string): TableReference[] {
  const tokens = significantTokens(tokenize(text));
  const found: TableReference[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const start = tokens[i];
    if (!isWord(start, "FROM") && !isWord(start, "JOIN")) continue;
    const inList = isWord(start, "FROM");
    let j = i + 1;
    for (;;) {
      let name = tokens[j];
      if (!isIdentifier(name)) break;
      j += 1;
      // schema.table
      while (isPunct(tokens[j], ".") && isIdentifier(tokens[j + 1])) {
        name = tokens[j + 1];
        j += 2;
      }
      if (name === undefined) break;
      let alias: string | null = null;
      if (isWord(tokens[j], "AS") && isIdentifier(tokens[j + 1])) j += 1;
      const candidate = tokens[j];
      if (isIdentifier(candidate) && !NOT_ALIASES.has(upper(candidate))) {
        alias = upper(candidate);
        j += 1;
      }
      found.push({ table: upper(name), alias });
      if (inList && isPunct(tokens[j], ",")) {
        j += 1;
        continue;
      }
      break;
    }
  }
  return found;
}

/**
 * The completion context at `offset`, or null when nothing should be suggested.
 * `text` is the whole document; only what comes before the cursor matters here.
 */
export function completionContext(text: string, offset: number): CompletionContext | null {
  if (offset < 0 || offset > text.length) return null;
  const all = tokenize(text.slice(0, offset));
  const last = all[all.length - 1];
  // Inside (or right at the end of) a string, an unfinished string or comment, or a line comment.
  if (last !== undefined && (last.kind === "string" || last.kind === "unterminated" || last.kind === "line_comment" || last.kind === "block_comment" || last.kind === "hint" || last.kind === "quoted_identifier")) return null;

  const tokens = significantTokens(all);
  let prefix = "";
  let upto = tokens.length;
  const typing = tokens[tokens.length - 1];
  if (typing !== undefined && typing.kind === "identifier" && typing.end === offset) {
    prefix = typing.text.toUpperCase();
    upto -= 1;
  } else if (last !== undefined && last.kind === "whitespace") {
    prefix = "";
  } else if (typing !== undefined && typing.end === offset && !isPunct(typing, ".") && !isPunct(typing, ",") && !isPunct(typing, "(")) {
    // A number, a bind, an operator and so on right at the cursor: not a place for names.
    return null;
  }
  const before = tokens.slice(0, upto);
  const prev = before[before.length - 1];

  if (isPunct(prev, ".")) {
    const owner = before[before.length - 2];
    return isIdentifier(owner) ? { kind: "column", prefix, qualifier: upper(owner) } : null;
  }

  const tableSlot = isWord(prev, "FROM") || isWord(prev, "JOIN") || (isPunct(prev, ",") && enclosingClause(before) === "FROM");
  if (tableSlot) return { kind: "table", prefix };
  // After a word that is itself in code (for example "FROM per_x |"), the next word is an alias or a keyword: no names.
  if (isIdentifier(prev) && !CLAUSE_KEYWORDS.has(upper(prev)) && enclosingClause(before) === "FROM") return null;
  return { kind: "column", prefix, qualifier: null };
}

/** The clause keyword the cursor is in, looking back at the same bracket level and then outwards. */
function enclosingClause(before: readonly Token[]): string | null {
  let depth = 0;
  for (let i = before.length - 1; i >= 0; i -= 1) {
    const t = before[i];
    if (t === undefined) continue;
    if (isPunct(t, ")")) depth += 1;
    else if (isPunct(t, "(")) depth = Math.max(0, depth - 1);
    else if (depth === 0 && isIdentifier(t) && CLAUSE_KEYWORDS.has(upper(t))) {
      const word = upper(t);
      // A join's ON, USING and the like are conditions, not the table list.
      return word === "JOIN" ? "FROM" : word;
    }
  }
  return null;
}
