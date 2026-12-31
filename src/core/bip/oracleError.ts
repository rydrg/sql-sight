/**
 * Oracle error text can quote a value from a row, for example "unable to convert string value
 * containing <value> to a number". These functions keep the codes and drop the text, for the
 * places that must not hold row data: the diagnostic log and the Ask AI question.
 */

/** ORA-06512 only says where an error happened. */
const LOCATION_CODE = "ORA-06512";

/** Every ORA code in a text, once each, in order. */
export function oracleCodes(text: string): string[] {
  return [...new Set(text.match(/\bORA-\d{5}\b/g) ?? [])].filter((code) => code !== LOCATION_CODE);
}

/** The fixed part of the most common errors in SELECT statements. Other codes are given without a text. */
const STANDARD_TEXT: Readonly<Record<string, string>> = {
  "ORA-00904": "invalid identifier",
  "ORA-00905": "missing keyword",
  "ORA-00906": "missing left parenthesis",
  "ORA-00907": "missing right parenthesis",
  "ORA-00911": "invalid character",
  "ORA-00918": "column ambiguously defined",
  "ORA-00920": "invalid relational operator",
  "ORA-00923": "FROM keyword not found where expected",
  "ORA-00932": "inconsistent datatypes",
  "ORA-00933": "SQL command not properly ended",
  "ORA-00934": "group function is not allowed here",
  "ORA-00936": "missing expression",
  "ORA-00937": "not a single-group group function",
  "ORA-00942": "table or view does not exist",
  "ORA-00979": "not a GROUP BY expression",
  "ORA-01031": "insufficient privileges",
  "ORA-01427": "single-row subquery returns more than one row",
  "ORA-01476": "divisor is equal to zero",
  "ORA-01489": "result of string concatenation is too long",
  "ORA-01722": "invalid number",
  "ORA-01756": "quoted string not properly terminated",
  "ORA-01789": "query block has incorrect number of result columns",
  "ORA-01790": "expression must have same datatype as corresponding expression",
  "ORA-01830": "date format picture ends before converting entire input string",
  "ORA-01841": "year is outside the permitted range",
  "ORA-01843": "not a valid month",
  "ORA-01858": "a non-numeric character was found where a numeric was expected",
  "ORA-01861": "literal does not match format string",
};

/**
 * An error that is safe to pass on. An Oracle error becomes its codes and their standard text, plus
 * the names it quotes that are also in `knownText` (the query and column names), which adds nothing new.
 * Text with no Oracle error in it is one of the app's own messages and stays as it is.
 */
export function shareableError(error: string, knownText: string): string {
  if (!/ORA-\d/i.test(error)) return error.trim();
  const codes = oracleCodes(error);
  if (codes.length === 0) return "An Oracle error.";
  const words = new Set(knownText.toUpperCase().match(/[\p{L}\p{N}_$#]+/gu) ?? []);
  const names = [...new Set([...error.matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? ""))].filter((name) => words.has(name.toUpperCase()));
  const lines = codes.map((code) => (STANDARD_TEXT[code] === undefined ? code : `${code}: ${STANDARD_TEXT[code]}`));
  return [...lines, ...(names.length === 0 ? [] : [`Names in the error: ${names.join(", ")}`])].join("\n");
}
