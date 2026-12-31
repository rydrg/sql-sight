/**
 * CSV exporter. Pure logic: turns a result into text. Writing the file is
 * the shell's job.
 *
 * Formula injection: a cell that a spreadsheet could read as a formula (it
 * starts with =, +, -, @, tab or carriage return) gets a leading apostrophe.
 * Plain numbers such as -5 or +3.2 are left alone so numeric data survives.
 */

import type { QueryResult } from "../bip/rowset";

export type CsvDelimiter = "," | ";" | "\t" | "|";

export interface CsvOptions {
  /** Default ",". */
  readonly delimiter?: CsvDelimiter;
  /** Default CRLF, which Excel and RFC 4180 expect. */
  readonly lineEnding?: "\r\n" | "\n";
  /** Prepend a UTF-8 byte order mark so Excel opens accents correctly. Default false. */
  readonly bom?: boolean;
}

const DELIMITERS: readonly string[] = [",", ";", "\t", "|"];
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/** Make a cell safe to open in a spreadsheet. */
export function neutralizeFormula(text: string): string {
  if (!FORMULA_START.test(text)) return text;
  if (PLAIN_NUMBER.test(text)) return text;
  return `'${text}`;
}

/** Characters that force quoting whatever the delimiter: a quote, a line break, or edge whitespace. */
const ALWAYS_QUOTE = /["\r\n]|^\s|\s$/;

function quote(text: string, delimiter: string): string {
  // One regex test covers the common case; the delimiter check only runs when that passes.
  const needsQuotes = ALWAYS_QUOTE.test(text) || text.includes(delimiter);
  return needsQuotes ? `"${text.replace(/"/g, '""')}"` : text;
}

function field(value: string | null, delimiter: string): string {
  return value === null ? "" : quote(neutralizeFormula(value), delimiter);
}

/** Lines of the file, header first, without line endings. */
export function* csvLines(result: QueryResult, delimiter: CsvDelimiter = ","): Generator<string> {
  if (!DELIMITERS.includes(delimiter)) throw new RangeError("Unsupported CSV delimiter.");
  yield result.columns.map((c) => field(c, delimiter)).join(delimiter);
  for (const row of result.rows) yield row.map((c) => field(c, delimiter)).join(delimiter);
}

export function toCsv(result: QueryResult, options: CsvOptions = {}): string {
  const eol = options.lineEnding ?? "\r\n";
  const body = Array.from(csvLines(result, options.delimiter ?? ",")).join(eol) + eol;
  return options.bom === true ? `\uFEFF${body}` : body;
}
