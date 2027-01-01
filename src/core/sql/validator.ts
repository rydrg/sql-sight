/**
 * SELECT-only validation. Works on tokens from the tokenizer, so text inside
 * strings and comments can never trigger or hide a rule. The aim is "accept one
 * plain SELECT or WITH query and nothing else". Anything unclear is rejected.
 *
 * This is a first line of defence, not the only one: a function called from a
 * SELECT can still have side effects, so the BIP data source should connect with a
 * read-only database account.
 */

import { significantTokens, tokenize } from "./tokenizer";
import type { Token } from "./tokenizer";

/** The report takes the SQL in up to nine pieces of 24,000 bytes (bip/request.ts). The rest is room for the row limit. */
export const MAX_SQL_BYTES = 200_000;

export type ValidationCode =
  | "empty"
  | "too_long"
  | "unterminated"
  | "unsupported_character"
  | "semicolon"
  | "slash_terminator"
  | "database_link"
  | "plsql"
  | "forbidden_keyword"
  | "not_select";

export type ValidationResult =
  | { readonly ok: true; readonly tokens: readonly Token[] }
  | { readonly ok: false; readonly code: ValidationCode; readonly message: string; readonly position: number | null };

/**
 * Words that start or contain a write, DDL, transaction-control or PL/SQL statement.
 * Matched only against unquoted identifier tokens, never inside strings or comments.
 * A column that really has one of these names can be quoted ("BEGIN") to pass.
 */
const FORBIDDEN_KEYWORDS: ReadonlySet<string> = new Set([
  "INSERT", "UPDATE", "DELETE", "MERGE", "UPSERT",
  "DROP", "CREATE", "ALTER", "TRUNCATE", "RENAME", "COMMENT", "PURGE", "FLASHBACK",
  "GRANT", "REVOKE", "AUDIT", "NOAUDIT", "ADMINISTER", "ASSOCIATE", "DISASSOCIATE",
  "COMMIT", "ROLLBACK", "SAVEPOINT", "LOCK",
  "EXECUTE", "EXEC", "CALL", "BEGIN", "DECLARE", "EXPLAIN", "ANALYZE",
]);

const NEVER_SQL_WORDS: ReadonlySet<string> = new Set(["FUNCTION", "PROCEDURE"]);

function fail(code: ValidationCode, message: string, position: number | null): ValidationResult {
  return { ok: false, code, message, position };
}

function upper(token: Token): string {
  return token.text.toUpperCase();
}

/** True when the token is alone on its line: the SQL*Plus statement terminator form. */
function isLoneSlash(sql: string, token: Token): boolean {
  let before = token.start - 1;
  while (before >= 0 && (sql[before] === " " || sql[before] === "\t")) before -= 1;
  const lineStart = before < 0 || sql[before] === "\n" || sql[before] === "\r";
  let after = token.end;
  while (after < sql.length && (sql[after] === " " || sql[after] === "\t")) after += 1;
  const lineEnd = after >= sql.length || sql[after] === "\n" || sql[after] === "\r";
  return lineStart && lineEnd;
}

/**
 * SELECT-only validation using a real tokenizer (never regular expressions).
 * Accepts one SELECT or WITH statement with no semicolon. Fails safe: anything
 * it does not understand is rejected.
 */
export function validateSelectOnly(sql: string): ValidationResult {
  const bytes = new TextEncoder().encode(sql).length;
  if (bytes > MAX_SQL_BYTES) {
    return fail("too_long", `The SQL is too long (${String(bytes)} bytes; the limit is ${String(MAX_SQL_BYTES)}).`, null);
  }

  const all = tokenize(sql);

  for (const t of all) {
    if (t.kind === "unterminated") {
      return fail("unterminated", "A string, quoted name or comment has no end mark. Add it.", t.start);
    }
    if (t.kind === "unknown") {
      return fail("unsupported_character", "The SQL contains a character that is not permitted. It can be a hidden space. Type the space again.", t.start);
    }
  }

  const code = significantTokens(all);
  const first = code[0];
  if (first === undefined) {
    return fail("empty", "Enter a SELECT statement to run.", null);
  }

  for (const t of code) {
    if (t.kind === "semicolon") {
      return fail("semicolon", "Remove the semicolon. SQL Sight runs a single SELECT statement and does not accept semicolons.", t.start);
    }
    if (t.kind === "punct" && t.text === "@") {
      return fail("database_link", "Database links (@) are not allowed.", t.start);
    }
    if (t.kind === "punct" && t.text === "/" && isLoneSlash(sql, t)) {
      return fail("slash_terminator", "A slash on its own line ends a statement and is not allowed. Remove it.", t.start);
    }
    if (t.kind === "identifier" && FORBIDDEN_KEYWORDS.has(upper(t))) {
      return fail("forbidden_keyword", `The keyword ${upper(t)} is not allowed. SQL Sight only runs SELECT statements.`, t.start);
    }
  }

  // Skip opening parentheses: "(SELECT ...)" is a valid query.
  let index = 0;
  while (code[index]?.kind === "punct" && code[index]?.text === "(") index += 1;
  const lead = code[index];
  const leadWord = lead?.kind === "identifier" ? upper(lead) : "";

  if (leadWord !== "SELECT" && leadWord !== "WITH") {
    return fail("not_select", "Only SELECT statements (including WITH queries) are allowed.", first.start);
  }

  if (leadWord === "WITH") {
    const next = code[index + 1];
    if (next?.kind === "identifier" && NEVER_SQL_WORDS.has(upper(next))) {
      return fail("plsql", "PL/SQL functions and procedures in a WITH clause are not allowed.", next.start);
    }
  }

  return { ok: true, tokens: code };
}
