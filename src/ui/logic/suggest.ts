import { COMMON_OBJECTS } from "../../core/metadata/commonObjects";
import { rankSuggestions } from "../../core/metadata/names";
import { completionContext, referencedTables } from "../../core/sql/completionContext";

export interface Suggestion {
  readonly label: string;
  readonly kind: "table" | "column";
}

export interface SuggestSource {
  /** Sorted table and view names for the tab's environment (empty when none are loaded yet). */
  readonly tables: readonly string[];
  /** Prefixes of each application, in ranking order (the first application's names are suggested first). */
  readonly prefixGroups: readonly (readonly string[])[];
  /** Column names of a table. May ask the tenant the first time. Resolves to an empty list when unknown. */
  readonly columnsOf: (table: string) => Promise<readonly string[]>;
}

/** The common Fusion tables and views. Their columns ship with the app, so they are offered before any names are loaded. */
const COMMON_SET: ReadonlySet<string> = new Set(COMMON_OBJECTS);
const COMMON_SORTED: readonly string[] = [...COMMON_OBJECTS].sort();

export const MAX_TABLE_SUGGESTIONS = 50;
export const MAX_COLUMN_SUGGESTIONS = 150;
/** How many tables of one query have their columns suggested. */
export const MAX_TABLES_FOR_COLUMNS = 5;

function matchColumns(prefix: string, columns: readonly string[]): string[] {
  if (prefix === "") return [...columns];
  const starts = columns.filter((c) => c.startsWith(prefix));
  const contains = prefix.length >= 2 ? columns.filter((c) => !c.startsWith(prefix) && c.includes(prefix)) : [];
  return [...starts, ...contains];
}

/** What to offer at `offset` in `text`. Never throws; a failed column lookup just means no suggestions. */
export async function buildSuggestions(text: string, offset: number, source: SuggestSource): Promise<Suggestion[]> {
  const context = completionContext(text, offset);
  if (context === null) return [];

  if (context.kind === "table") {
    // With no names loaded yet, the common tables stand in.
    const names = source.tables.length > 0 ? source.tables : COMMON_SORTED;
    return rankSuggestions(context.prefix, names, source.prefixGroups, MAX_TABLE_SUGGESTIONS).map((label) => ({ label, kind: "table" as const }));
  }

  // Only ask about tables that exist, so typing a half-finished name never sends a query.
  const known = new Set(source.tables);
  const usable = (table: string): boolean => known.has(table) || COMMON_SET.has(table);
  const references = referencedTables(text);

  let tables: string[];
  if (context.qualifier !== null) {
    const q = context.qualifier;
    const byAlias = references.find((r) => r.alias === q);
    const table = byAlias?.table ?? (references.some((r) => r.table === q) || known.has(q) || COMMON_SET.has(q) ? q : null);
    tables = table !== null ? [table] : [];
  } else {
    tables = [...new Set(references.map((r) => r.table))].slice(0, MAX_TABLES_FOR_COLUMNS);
  }

  const lists = await Promise.all(
    tables.filter(usable).map(async (table) => {
      try {
        return await source.columnsOf(table);
      } catch {
        return [];
      }
    }),
  );
  const merged = [...new Set(lists.flat())];
  return matchColumns(context.prefix, merged)
    .slice(0, MAX_COLUMN_SUGGESTIONS)
    .map((label) => ({ label, kind: "column" as const }));
}
