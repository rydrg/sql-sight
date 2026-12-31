/**
 * SQL formatting. Pure logic. The layout comes from the `sql-formatter` library;
 * this wrapper makes sure the library can never change what a query means.
 *
 * Safety rule: after formatting, the query is split into tokens again and must
 * match the original token for token. Only the spaces and line breaks between
 * tokens may differ (and the spacing inside comments). If anything else differs,
 * or the library fails, or the text has something the tokenizer cannot read
 * (an unterminated string or comment), the original text is returned unchanged
 * and the person is told why.
 */

import { format } from "sql-formatter";
import { tokenize } from "./tokenizer";
import type { Token } from "./tokenizer";

export const MAX_FORMAT_CHARS = 100_000;

export type FormatResult =
  | { readonly ok: true; readonly text: string; /** True when the text was already formatted. */ readonly unchanged: boolean }
  | { readonly ok: false; readonly message: string };

const fail = (message: string): FormatResult => ({ ok: false, message });

/**
 * What must stay identical for one token. Comments may be re-spaced; everything else must match exactly.
 * When keyword case is changed on purpose, plain words (keywords and names) may differ in letter case only.
 */
function signature(token: Token, ignoreWordCase: boolean): string {
  if (token.kind === "line_comment" || token.kind === "block_comment" || token.kind === "hint") {
    return `${token.kind}:${token.text.replace(/\s+/g, " ").trim()}`;
  }
  if (ignoreWordCase && token.kind === "identifier") return `${token.kind}:${token.text.toUpperCase()}`;
  return `${token.kind}:${token.text}`;
}

/** True when both texts have the same tokens in the same order. */
export function sameTokens(before: string, after: string, ignoreWordCase = false): boolean {
  // Comments are compared too: formatting may re-space them but never change their words.
  const a = tokenize(before).filter((t) => t.kind !== "whitespace").map((t) => signature(t, ignoreWordCase));
  const b = tokenize(after).filter((t) => t.kind !== "whitespace").map((t) => signature(t, ignoreWordCase));
  return a.length === b.length && a.every((sig, i) => sig === b[i]);
}

/** How Format lays a query out, beyond the indent width. */
export interface FormatStyle {
  /** Letter case of keywords: leave as typed, or force upper or lower case. */
  readonly keywordCase: "preserve" | "upper" | "lower";
  /** Where the comma between list items goes: at the end of a line, or at the start of the next. */
  readonly commaPosition: "end" | "start";
  /** Where AND and OR go when a condition is split over lines. */
  readonly logicalOperator: "before" | "after";
  /** Standard layout, or keywords aligned in a column (left or right aligned). */
  readonly indentStyle: "standard" | "tabularLeft" | "tabularRight";
  /** No spaces around operators such as = and +. */
  readonly denseOperators: boolean;
  /** Indent with tab characters instead of spaces. */
  readonly useTabs: boolean;
  /** Longest a parenthesised expression may be before it is split over lines. */
  readonly expressionWidth: 50 | 80 | 120;
}

export const DEFAULT_FORMAT_STYLE: FormatStyle = {
  keywordCase: "preserve",
  commaPosition: "end",
  logicalOperator: "before",
  indentStyle: "standard",
  denseOperators: false,
  useTabs: false,
  expressionWidth: 50,
};

export interface FormatOptions {
  /** Spaces per indent level. Default 2. */
  readonly indent?: number;
  readonly style?: FormatStyle;
}

/**
 * Move each list comma from the end of a line to the start of the next one ("comma first").
 * Lines with a comment are left alone, so a comment is never separated from its line.
 */
export function commaFirst(text: string): string {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length - 1; i += 1) {
    const line = lines[i] ?? "";
    const next = lines[i + 1] ?? "";
    if (!line.trimEnd().endsWith(",") || line.includes("--") || line.includes("/*")) continue;
    if (next.trim() === "" || next.trimStart().startsWith("--") || next.trimStart().startsWith("/*")) continue;
    lines[i] = line.trimEnd().slice(0, -1);
    const indent = /^\s*/.exec(next)?.[0] ?? "";
    lines[i + 1] = `${indent}, ${next.slice(indent.length)}`;
  }
  return lines.join("\n");
}

export function formatSql(sql: string, options: FormatOptions = {}): FormatResult {
  if (sql.trim() === "") return { ok: true, text: sql, unchanged: true };
  if (sql.length > MAX_FORMAT_CHARS) return fail("This query is too long to format.");
  const style = options.style ?? DEFAULT_FORMAT_STYLE;
  const before = tokenize(sql);
  if (before.some((t) => t.kind === "unterminated" || t.kind === "unknown")) {
    return fail("The query has an unfinished string or comment, or a character SQL Sight does not recognise, so it was not formatted.");
  }
  let formatted: string;
  try {
    formatted = format(sql, {
      language: "plsql",
      tabWidth: options.indent ?? 2,
      useTabs: style.useTabs,
      keywordCase: style.keywordCase,
      identifierCase: "preserve",
      dataTypeCase: "preserve",
      functionCase: "preserve",
      indentStyle: style.indentStyle,
      logicalOperatorNewline: style.logicalOperator,
      denseOperators: style.denseOperators,
      expressionWidth: style.expressionWidth,
      paramTypes: { named: [":"], numbered: [":"] },
    });
  } catch {
    return fail("The query could not be formatted. Check that it is complete SQL.");
  }
  // Keep the person's line ending style and drop trailing spaces the library may leave.
  const eol = sql.includes("\r\n") ? "\r\n" : "\n";
  const tidy = formatted.replace(/[ \t]+$/gm, "").replace(/\r?\n/g, "\n");
  const text = (style.commaPosition === "start" ? commaFirst(tidy) : tidy).replace(/\n/g, eol);
  if (!sameTokens(sql, text, style.keywordCase !== "preserve")) return fail("Formatting would have changed the query, so it was left as it is.");
  return { ok: true, text, unchanged: text === sql };
}
