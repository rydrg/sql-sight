/**
 * Expand * to columns. Finds a `*` (or `alias.*`) in a select list and the
 * tables of that same query, so the caller can look up their columns and replace
 * the star with the column names. Pure logic on top of the tokenizer: it never
 * parses a whole query, only the select list around the star and its FROM list.
 */

import { significantTokens, tokenize } from "./tokenizer";
import type { Token } from "./tokenizer";

/** One table whose columns replace the star. */
export interface StarTable {
  /** Upper-case table or view name, without a schema: the name the columns are looked up by. */
  readonly table: string;
  /** The alias or table name as typed, used to qualify each column; null when columns need no qualifier. */
  readonly qualifier: string | null;
}

export interface StarPlan {
  /** The text range that is replaced: the `*`, or `alias.*`. */
  readonly start: number;
  readonly end: number;
  readonly tables: readonly StarTable[];
}

export type StarPlanResult = { readonly ok: true; readonly plan: StarPlan } | { readonly ok: false; readonly message: string };

const fail = (message: string): StarPlanResult => ({ ok: false, message });

const up = (t: Token | undefined): string => (t?.text ?? "").toUpperCase();
const isWord = (t: Token | undefined, word: string): boolean => t?.kind === "identifier" && up(t) === word;
const isPunct = (t: Token | undefined, p: string): boolean => t?.kind === "punct" && t.text === p;
const isName = (t: Token | undefined): t is Token => t?.kind === "identifier" || t?.kind === "quoted_identifier";

/** Words that end a FROM list. */
const FROM_END = new Set(["WHERE", "GROUP", "ORDER", "HAVING", "UNION", "MINUS", "INTERSECT", "CONNECT", "START", "FETCH", "OFFSET", "FOR", "MODEL", "WINDOW"]);
/** Words after a table that are never its alias. */
const NOT_ALIASES = new Set([...FROM_END, "JOIN", "LEFT", "RIGHT", "FULL", "INNER", "OUTER", "CROSS", "NATURAL", "ON", "USING", "AS", "PARTITION", "SAMPLE", "VERSIONS", "PIVOT", "UNPIVOT"]);

interface Star {
  readonly index: number;
  /** Index of the qualifier name for `alias.*`, or -1 for a bare `*`. */
  readonly qualifierIndex: number;
}

function nameOf(token: Token): string {
  return token.kind === "quoted_identifier" ? token.text.slice(1, -1) : token.text;
}

/** Paren depth of every token (the depth inside the parentheses it sits in). */
function depths(tokens: readonly Token[]): number[] {
  const result: number[] = [];
  let depth = 0;
  for (const t of tokens) {
    if (isPunct(t, ")")) depth = Math.max(0, depth - 1);
    result.push(depth);
    if (isPunct(t, "(")) depth += 1;
  }
  return result;
}

/** The stars that stand for "all columns": bare after SELECT, DISTINCT or a comma, or `name.*`. Multiplication and count(*) are not. */
function selectListStars(tokens: readonly Token[]): Star[] {
  const found: Star[] = [];
  tokens.forEach((t, i) => {
    if (!isPunct(t, "*")) return;
    const before = tokens[i - 1];
    if (isWord(before, "SELECT") || isWord(before, "DISTINCT") || isWord(before, "UNIQUE") || isWord(before, "ALL") || isPunct(before, ",")) {
      found.push({ index: i, qualifierIndex: -1 });
    } else if (isPunct(before, ".") && isName(tokens[i - 2])) {
      // schema.alias.* : the name right before the final dot is the one that counts.
      found.push({ index: i, qualifierIndex: i - 2 });
    }
  });
  return found;
}

/** The tables in the FROM list that starts after tokens[from], at paren depth `depth`. Null when it holds something we cannot read (a subquery). */
function fromTables(tokens: readonly Token[], level: readonly number[], from: number, depth: number): { tables: { table: string; alias: string | null }[] } | { problem: string } {
  const tables: { table: string; alias: string | null }[] = [];
  let j = from + 1;
  for (;;) {
    // JOIN keywords between tables: skip to the name after JOIN.
    const t = tokens[j];
    if (t === undefined || (level[j] ?? 0) < depth) break;
    if (isPunct(t, "(")) return { problem: "This query reads from a subquery, so its columns are not known. Write the column names, or expand a star in the subquery itself." };
    if (!isName(t)) break;
    let name = t;
    j += 1;
    while (isPunct(tokens[j], ".") && isName(tokens[j + 1])) {
      name = tokens[j + 1] as Token;
      j += 2;
    }
    let alias: string | null = null;
    if (isWord(tokens[j], "AS") && isName(tokens[j + 1])) j += 1;
    const candidate = tokens[j];
    if (isName(candidate) && !NOT_ALIASES.has(up(candidate))) {
      alias = nameOf(candidate);
      j += 1;
    }
    tables.push({ table: nameOf(name).toUpperCase(), alias });
    // Move on to the next table: past ON conditions and join words, until a comma, JOIN or the end of the list.
    let next = -1;
    for (let k = j; k < tokens.length; k += 1) {
      const tk = tokens[k];
      if (tk === undefined || (level[k] ?? 0) < depth) break;
      if ((level[k] ?? 0) > depth) continue;
      if (tk.kind === "punct" && tk.text === ";") break;
      if (isPunct(tk, ",") || isWord(tk, "JOIN")) {
        next = k + 1;
        break;
      }
      if (FROM_END.has(up(tk))) break;
    }
    if (next === -1) break;
    j = next;
    // A join may be written JOIN (subquery) or JOIN table; skip a leading paren as a subquery.
  }
  return { tables };
}

/**
 * Work out which star to expand and which tables feed it. `selectionStart` and
 * `selectionEnd` are the cursor or selection in the text. With no star at the
 * cursor, a query with exactly one expandable star uses that one.
 */
export function planStarExpansion(text: string, selectionStart: number, selectionEnd: number): StarPlanResult {
  const tokens = significantTokens(tokenize(text));
  if (tokens.some((t) => t.kind === "unterminated" || t.kind === "unknown")) return fail("The query has an unfinished string or comment, so the * cannot be expanded yet.");
  const stars = selectListStars(tokens);
  if (stars.length === 0) return fail("There is no * in a select list to expand.");

  const reach = (s: Star): { start: number; end: number } => ({ start: (s.qualifierIndex === -1 ? tokens[s.index] : tokens[s.qualifierIndex])?.start ?? 0, end: tokens[s.index]?.end ?? 0 });
  const touching = stars.filter((s) => {
    const { start, end } = reach(s);
    return selectionStart <= end && selectionEnd >= start;
  });
  let chosen: Star | undefined;
  if (touching.length === 1) chosen = touching[0];
  else if (touching.length === 0 && stars.length === 1) chosen = stars[0];
  else return fail("Put the cursor on the * you want to expand.");
  if (chosen === undefined) return fail("There is no * in a select list to expand.");

  const level = depths(tokens);
  const depth = level[chosen.index] ?? 0;
  // The FROM of the same query: the first FROM at this depth after the star, before the query ends.
  let from = -1;
  for (let k = chosen.index + 1; k < tokens.length; k += 1) {
    if ((level[k] ?? 0) < depth) break;
    if ((level[k] ?? 0) === depth && isWord(tokens[k], "FROM")) {
      from = k;
      break;
    }
  }
  if (from === -1) return fail("This select list has no FROM, so there are no columns to list.");
  const listed = fromTables(tokens, level, from, depth);
  if ("problem" in listed) return fail(listed.problem);
  if (listed.tables.length === 0) return fail("Could not read the table after FROM.");

  const { start, end } = reach(chosen);
  if (chosen.qualifierIndex !== -1) {
    const qualifierToken = tokens[chosen.qualifierIndex];
    if (qualifierToken === undefined) return fail("Could not read the name before .*");
    const typed = nameOf(qualifierToken);
    const match = listed.tables.find((t) => (t.alias ?? t.table).toUpperCase() === typed.toUpperCase());
    if (match === undefined) return fail(`${typed} is not a table or alias of this query.`);
    return { ok: true, plan: { start, end, tables: [{ table: match.table, qualifier: typed }] } };
  }
  const many = listed.tables.length > 1;
  return { ok: true, plan: { start, end, tables: listed.tables.map((t) => ({ table: t.table, qualifier: many ? (t.alias ?? t.table) : null })) } };
}

/** The replacement text, given the columns of each table in the plan (by upper-case table name). */
export function buildStarReplacement(plan: StarPlan, columns: ReadonlyMap<string, readonly string[]>): { readonly ok: true; readonly text: string; readonly count: number } | { readonly ok: false; readonly message: string } {
  const parts: string[] = [];
  for (const t of plan.tables) {
    const names = columns.get(t.table) ?? [];
    if (names.length === 0) return { ok: false, message: `The columns of ${t.table} are not known. Open it in Tables and Views first, or get the names there.` };
    for (const name of names) parts.push(t.qualifier === null ? name : `${t.qualifier}.${name}`);
  }
  return { ok: true, text: parts.join(", "), count: parts.length };
}
