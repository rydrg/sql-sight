/**
 * Oracle SQL tokenizer. Pure logic, no framework imports.
 *
 * It does not parse SQL. It splits text into tokens so that the SELECT-only
 * validator can look only at real code, never at the inside of strings or
 * comments. Anything it does not recognise becomes an `unknown` token, and the
 * validator rejects those (fail safe).
 */

export type TokenKind =
  | "whitespace"
  | "line_comment"
  | "block_comment"
  | "hint"
  | "string"
  | "quoted_identifier"
  | "identifier"
  | "number"
  | "bind"
  | "punct"
  | "semicolon"
  | "unterminated"
  | "unknown";

export interface Token {
  readonly kind: TokenKind;
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

const WHITESPACE = /[ \t\r\n\f\v]+/y;
const Q_QUOTE_OPEN = /[nN]?[qQ]'/y;
const STRING_OPEN = /[nN]?'/y;
const BIND = /:(?:[\p{L}_][\p{L}\p{N}_$#]*|\d+)/yu;
const NUMBER = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[fFdD]?/y;
const IDENTIFIER = /[\p{L}_][\p{L}\p{N}_$#]*/yu;
const PUNCT = /[()[\]{},.*+\-/%<>=!|^~?@:&#\\]/y;

const CLOSING_DELIMITER: Readonly<Record<string, string>> = {
  "[": "]",
  "{": "}",
  "(": ")",
  "<": ">",
};

function matchAt(re: RegExp, text: string, index: number): string | null {
  re.lastIndex = index;
  const m = re.exec(text);
  return m === null ? null : m[0];
}

/** Scan a q'...' literal that starts at `index`. Returns the end index or -1. */
function scanQQuote(sql: string, index: number, openLength: number): number {
  const delimiterIndex = index + openLength;
  const delimiter = sql[delimiterIndex];
  if (delimiter === undefined || /[ \t\r\n\f\v]/.test(delimiter)) return -1;
  const closing = CLOSING_DELIMITER[delimiter] ?? delimiter;
  const close = sql.indexOf(`${closing}'`, delimiterIndex + 1);
  return close === -1 ? -1 : close + 2;
}

export function tokenize(sql: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  const push = (kind: TokenKind, end: number): void => {
    tokens.push({ kind, text: sql.slice(i, end), start: i, end });
    i = end;
  };

  while (i < sql.length) {
    const ws = matchAt(WHITESPACE, sql, i);
    if (ws !== null) {
      push("whitespace", i + ws.length);
      continue;
    }

    if (sql.startsWith("--", i)) {
      let end = i + 2;
      while (end < sql.length && sql[end] !== "\n" && sql[end] !== "\r") end += 1;
      push("line_comment", end);
      continue;
    }

    if (sql.startsWith("/*", i)) {
      const close = sql.indexOf("*/", i + 2);
      if (close === -1) {
        push("unterminated", sql.length);
      } else {
        push(sql.startsWith("/*+", i) ? "hint" : "block_comment", close + 2);
      }
      continue;
    }

    const qOpen = matchAt(Q_QUOTE_OPEN, sql, i);
    if (qOpen !== null) {
      const end = scanQQuote(sql, i, qOpen.length);
      push(end === -1 ? "unterminated" : "string", end === -1 ? sql.length : end);
      continue;
    }

    const sOpen = matchAt(STRING_OPEN, sql, i);
    if (sOpen !== null) {
      let end = i + sOpen.length;
      let closed = false;
      while (end < sql.length) {
        if (sql[end] === "'") {
          if (sql[end + 1] === "'") {
            end += 2;
            continue;
          }
          end += 1;
          closed = true;
          break;
        }
        end += 1;
      }
      push(closed ? "string" : "unterminated", end);
      continue;
    }

    if (sql[i] === '"') {
      const close = sql.indexOf('"', i + 1);
      if (close === -1) {
        push("unterminated", sql.length);
      } else {
        push("quoted_identifier", close + 1);
      }
      continue;
    }

    const bind = matchAt(BIND, sql, i);
    if (bind !== null) {
      push("bind", i + bind.length);
      continue;
    }

    const num = matchAt(NUMBER, sql, i);
    if (num !== null) {
      push("number", i + num.length);
      continue;
    }

    const ident = matchAt(IDENTIFIER, sql, i);
    if (ident !== null) {
      push("identifier", i + ident.length);
      continue;
    }

    if (sql[i] === ";") {
      push("semicolon", i + 1);
      continue;
    }

    if (matchAt(PUNCT, sql, i) !== null) {
      push("punct", i + 1);
      continue;
    }

    // Anything else (control characters, zero-width or bidirectional marks,
    // non-breaking spaces, unsupported symbols): one code point, rejected later.
    const codePoint = sql.codePointAt(i);
    push("unknown", i + (codePoint !== undefined && codePoint > 0xffff ? 2 : 1));
  }

  return tokens;
}

/** Tokens that carry meaning: everything except whitespace and comments (hints count as comments). */
export function significantTokens(tokens: readonly Token[]): Token[] {
  return tokens.filter(
    (t) => t.kind !== "whitespace" && t.kind !== "line_comment" && t.kind !== "block_comment" && t.kind !== "hint",
  );
}
