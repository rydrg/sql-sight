/**
 * Bind variable support.
 *
 * The BIP proxy accepts a single text parameter, so real database binds are not
 * available. Instead, each :name in the SQL is replaced by a literal that this
 * module builds itself from a typed value. Values are never pasted in as raw
 * text: text is quoted with every quote doubled, numbers and dates must match a
 * strict format, and anything else is refused. Only real bind tokens are
 * replaced, never text inside strings or comments (the tokenizer decides).
 */

import { significantTokens, tokenize } from "../sql/tokenizer";
import type { Token } from "../sql/tokenizer";

export type BindValue =
  | { readonly type: "text"; readonly value: string }
  | { readonly type: "number"; readonly value: string }
  | { readonly type: "date"; readonly value: string }
  | { readonly type: "timestamp"; readonly value: string }
  | { readonly type: "null" };

export type BindProblemCode = "missing" | "invalid_text" | "invalid_number" | "invalid_date" | "invalid_timestamp";

export interface BindProblem {
  readonly code: BindProblemCode;
  /** Bind name without the colon, as written in the SQL. */
  readonly name: string;
  readonly message: string;
}

export type BindResult =
  | { readonly ok: true; readonly sql: string }
  | { readonly ok: false; readonly problems: readonly BindProblem[] };

/** Longest text bind accepted (the whole statement is limited to about 200 KB). */
export const MAX_TEXT_BIND_CHARS = 4000;

const NUMBER_FORMAT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const DATE_FORMAT = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIMESTAMP_FORMAT = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?$/;
// Control characters other than tab, line feed and carriage return.
// eslint-disable-next-line no-control-regex
const FORBIDDEN_TEXT = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u2028\u2029]/;

/** Bind names in order of first use. Names are case-insensitive, as in Oracle. */
export function extractBindNames(sql: string): string[] {
  return namesFrom(tokenize(sql));
}

function namesFrom(tokens: readonly Token[]): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const token of significantTokens(tokens)) {
    if (token.kind !== "bind") continue;
    const name = token.text.slice(1);
    const key = name.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  return names;
}

function isRealDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= (days[month - 1] ?? 0);
}

function datePartsValid(m: RegExpExecArray): boolean {
  const year = Number(m[1]);
  return year >= 1 && isRealDate(year, Number(m[2]), Number(m[3]));
}

function toLiteral(name: string, value: BindValue): { literal: string } | { problem: BindProblem } {
  const fail = (code: BindProblemCode, message: string): { problem: BindProblem } => ({
    problem: { code, name, message },
  });
  switch (value.type) {
    case "null":
      return { literal: "NULL" };
    case "text": {
      if (value.value.length > MAX_TEXT_BIND_CHARS) {
        return fail("invalid_text", `The value for :${name} is longer than ${String(MAX_TEXT_BIND_CHARS)} characters.`);
      }
      if (FORBIDDEN_TEXT.test(value.value)) {
        return fail("invalid_text", `The value for :${name} contains a control character.`);
      }
      return { literal: `'${value.value.replace(/'/g, "''")}'` };
    }
    case "number": {
      const text = value.value.trim();
      if (!NUMBER_FORMAT.test(text) || text.length > 60) {
        return fail("invalid_number", `The value for :${name} is not a number.`);
      }
      return { literal: text };
    }
    case "date": {
      const m = DATE_FORMAT.exec(value.value.trim());
      if (m === null || !datePartsValid(m)) {
        return fail("invalid_date", `The value for :${name} is not a valid date. Use YYYY-MM-DD.`);
      }
      return { literal: `DATE '${m[1] ?? ""}-${m[2] ?? ""}-${m[3] ?? ""}'` };
    }
    case "timestamp": {
      const m = TIMESTAMP_FORMAT.exec(value.value.trim());
      const valid =
        m !== null && datePartsValid(m) && Number(m[4]) <= 23 && Number(m[5]) <= 59 && Number(m[6]) <= 59;
      if (m === null || !valid) {
        return fail("invalid_timestamp", `The value for :${name} is not a valid date and time. Use YYYY-MM-DD HH:MM:SS.`);
      }
      const fraction = m[7] === undefined ? "" : `.${m[7]}`;
      return { literal: `TIMESTAMP '${m[1] ?? ""}-${m[2] ?? ""}-${m[3] ?? ""} ${m[4] ?? ""}:${m[5] ?? ""}:${m[6] ?? ""}${fraction}'` };
    }
  }
}

/**
 * Replace every bind token with a literal built from its typed value.
 * `values` is keyed by bind name, matched case-insensitively. Extra values are
 * ignored. A missing or invalid value fails the whole call; nothing is run.
 */
export function applyBinds(sql: string, values: Readonly<Record<string, BindValue>>): BindResult {
  const byName = new Map<string, BindValue>();
  for (const [name, value] of Object.entries(values)) byName.set(name.toUpperCase(), value);

  const literals = new Map<string, string>();
  const problems: BindProblem[] = [];
  const tokens = tokenize(sql);
  for (const name of namesFrom(tokens)) {
    const key = name.toUpperCase();
    const value = byName.get(key);
    if (value === undefined) {
      problems.push({ code: "missing", name, message: `Enter a value for :${name}.` });
      continue;
    }
    const built = toLiteral(name, value);
    if ("problem" in built) problems.push(built.problem);
    else literals.set(key, built.literal);
  }
  if (problems.length > 0) return { ok: false, problems };

  let out = "";
  for (const token of tokens) {
    const literal = token.kind === "bind" ? literals.get(token.text.slice(1).toUpperCase()) : undefined;
    out += literal ?? token.text;
  }
  return { ok: true, sql: out };
}
