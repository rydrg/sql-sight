import { referencedTables } from "../../core/sql/completionContext";

/** Most tables whose columns go into a question. */
export const MAX_SCHEMA_TABLES = 5;

/** The tables of the query that exist in the loaded names, in the order the query mentions them. */
export function schemaTables(sql: string, knownTables: readonly string[]): string[] {
  const known = new Set(knownTables);
  const found: string[] = [];
  for (const ref of referencedTables(sql)) {
    if (known.has(ref.table) && !found.includes(ref.table)) found.push(ref.table);
  }
  return found.slice(0, MAX_SCHEMA_TABLES);
}

/** What to tell the person after a question was opened. */
export function openedMessage(result: { readonly providerName: string; readonly copied: boolean; readonly truncated: boolean }): string {
  if (result.copied && result.truncated) return `Opened ${result.providerName}. The question is on your clipboard. Paste it into the assistant.`;
  if (result.copied) return `Opened ${result.providerName}. Your question is on the clipboard: paste it there.`;
  return `Opened ${result.providerName} with your question.`;
}

/** Wait for `work`, but give up after `ms` and use `fallback`, so a slow lookup never holds up the button. */
export async function withTimeout<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => {
      resolve(fallback);
    }, ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
