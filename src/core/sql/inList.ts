/**
 * Paste as IN list. Turns pasted values (a spreadsheet column, a list from an
 * email, "1, 2, 3") into the text of an SQL IN list: ('A', 'B') or (1, 2, 3).
 * Pure logic. Text values are quoted with every quote doubled, so a value can
 * never break out of its string.
 */

/** Oracle refuses more than 1,000 items in one IN list (ORA-01795). */
export const MAX_IN_LIST_ITEMS = 1000;

export type InListResult =
  | { readonly ok: true; readonly text: string; readonly count: number; /** Repeated values that were left out. */ readonly duplicates: number }
  | { readonly ok: false; readonly message: string };

/** A plain number the database reads back as the same text: no leading zeros, at most 15 digits. */
const PLAIN_NUMBER = /^-?(?:0|[1-9]\d{0,14})(?:\.\d{1,14})?$/;

/** Remove one pair of matching quotes the value was already wrapped in ('A' or "A"). */
function unquote(value: string): string {
  if (value.length >= 2) {
    const first = value[0];
    if ((first === "'" || first === '"') && value.endsWith(first)) return value.slice(1, -1).split(first + first).join(first);
  }
  return value;
}

export function buildInList(pasted: string): InListResult {
  const values: string[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  // Lines, tabs, commas and semicolons separate values. Spaces do not, so "Mary Smith" stays one value.
  for (const raw of pasted.split(/[\r\n\t,;]+/)) {
    const value = unquote(raw.trim());
    if (value === "") continue;
    if (seen.has(value)) {
      duplicates += 1;
      continue;
    }
    seen.add(value);
    values.push(value);
  }
  if (values.length === 0) return { ok: false, message: "The clipboard has no values to turn into a list. Copy a column or a list of values first." };
  if (values.length > MAX_IN_LIST_ITEMS) {
    return { ok: false, message: `The list has ${values.length.toLocaleString("en-US")} values, but Oracle allows at most ${MAX_IN_LIST_ITEMS.toLocaleString("en-US")} in one IN list. Split it into smaller lists.` };
  }
  if (values.some((v) => v.includes("\0"))) return { ok: false, message: "The clipboard has characters that cannot go in a query." };
  const numeric = values.every((v) => PLAIN_NUMBER.test(v));
  const items = values.map((v) => (numeric ? v : `'${v.split("'").join("''")}'`));
  return { ok: true, text: `(${items.join(", ")})`, count: values.length, duplicates };
}
