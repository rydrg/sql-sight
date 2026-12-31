/**
 * Format only the selected part of a query. Pure logic.
 *
 * A selection that is complete (parentheses balance and no string, comment or word is cut
 * in half) is formatted as it is. A selection that is not complete is widened to the whole
 * statement it sits in: a statement ends at a semicolon or at a blank line outside
 * parentheses. The first line stays where it is; the lines after it keep the indent of the
 * line the selection starts on. The same safety check as Format applies: if the tokens
 * would change, nothing is replaced.
 */

import { formatSql } from "./format";
import type { FormatOptions } from "./format";
import { tokenize } from "./tokenizer";

export type SelectionFormat =
  | {
      readonly ok: true;
      /** Replace text[start, end) with `text`. */
      readonly start: number;
      readonly end: number;
      readonly text: string;
      readonly unchanged: boolean;
      /** True when the selection was widened to the whole statement. */
      readonly widened: boolean;
    }
  | { readonly ok: false; readonly message: string };

const isSpace = (c: string | undefined): boolean => c === " " || c === "\t" || c === "\r" || c === "\n" || c === "\f" || c === "\v";

/** The range with white space trimmed off both ends. */
function trimmed(text: string, start: number, end: number): { start: number; end: number } {
  let a = start;
  let b = end;
  while (a < b && isSpace(text[a])) a += 1;
  while (b > a && isSpace(text[b - 1])) b -= 1;
  return { start: a, end: b };
}

/** True when the parentheses in the text balance and never close more than they open. */
function balanced(text: string): boolean {
  let depth = 0;
  for (const token of tokenize(text)) {
    if (token.kind !== "punct") continue;
    if (token.text === "(") depth += 1;
    else if (token.text === ")") {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

/** The statement around the range: after the last boundary before it, up to the first boundary after it. */
function statementAround(text: string, start: number, end: number): { start: number; end: number } {
  let depth = 0;
  let from = 0;
  let to = text.length;
  for (const token of tokenize(text)) {
    if (token.kind === "punct" && token.text === "(") depth += 1;
    else if (token.kind === "punct" && token.text === ")") depth = Math.max(0, depth - 1);
    const boundary = token.kind === "semicolon" || (token.kind === "whitespace" && depth === 0 && (token.text.match(/\n/g) ?? []).length >= 2);
    if (!boundary) continue;
    if (token.end <= start) from = token.end;
    else if (token.start >= end) {
      to = token.start;
      break;
    }
  }
  return trimmed(text, from, to);
}

/** The white space at the start of the line that holds `offset`. */
function lineIndent(text: string, offset: number): string {
  const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart))?.[0] ?? "";
}

export function formatSelection(text: string, selStart: number, selEnd: number, options: FormatOptions = {}): SelectionFormat {
  const first = trimmed(text, Math.max(0, Math.min(selStart, selEnd)), Math.min(text.length, Math.max(selStart, selEnd)));
  if (first.start >= first.end) return { ok: false, message: "Select some SQL to format, or clear the selection to format the whole query." };
  // A word, string or comment that the selection cuts in half makes the selection incomplete.
  const cut = tokenize(text).some((t) => t.kind !== "whitespace" && ((t.start < first.start && first.start < t.end) || (t.start < first.end && first.end < t.end)));
  const complete = !cut && balanced(text.slice(first.start, first.end));
  const range = complete ? first : statementAround(text, first.start, first.end);
  const piece = text.slice(range.start, range.end);
  const result = formatSql(piece, options);
  if (!result.ok) return result;
  const indent = lineIndent(text, range.start);
  const replacement = indent === "" ? result.text : result.text.replace(/(\r?\n)(?=[^\r\n])/g, `$1${indent}`);
  return { ok: true, start: range.start, end: range.end, text: replacement, unchanged: replacement === piece, widened: !complete };
}
