import type { HistoryEntry, HistoryFilter, HistoryStore } from "../../src/core/history/history";

/** In-memory HistoryStore for tests. Mirrors the contract the SQLite adapter must meet. */
export function createMemoryHistoryStore(): HistoryStore & { readonly rows: HistoryEntry[] } {
  const rows: HistoryEntry[] = [];
  let nextId = 1;
  const newestFirst = (): HistoryEntry[] => [...rows].sort((a, b) => b.executedAt.localeCompare(a.executedAt) || b.id - a.id);
  return {
    rows,
    insert(entry) {
      const id = nextId++;
      rows.push({ ...entry, id });
      return id;
    },
    list(filter: HistoryFilter) {
      const text = filter.text?.toLowerCase();
      return newestFirst()
        .filter((r) => filter.environmentId === undefined || r.environmentId === filter.environmentId)
        .filter((r) => filter.tabId === undefined || r.tabId === filter.tabId)
        .filter((r) => text === undefined || r.sql.toLowerCase().includes(text))
        .slice(filter.offset, filter.offset + filter.limit);
    },
    count: () => rows.length,
    deleteOlderThan(iso) {
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i--) if ((rows[i]?.executedAt ?? "") < iso) rows.splice(i, 1);
      return before - rows.length;
    },
    trimToNewest(keep) {
      const drop = newestFirst().slice(keep);
      for (const d of drop) rows.splice(rows.indexOf(d), 1);
      return drop.length;
    },
    deleteById(id) {
      const i = rows.findIndex((r) => r.id === id);
      if (i === -1) return false;
      rows.splice(i, 1);
      return true;
    },
    deleteByTab(tabId) {
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i]?.tabId === tabId) rows.splice(i, 1);
      return before - rows.length;
    },
    clear() {
      rows.length = 0;
    },
  };
}
