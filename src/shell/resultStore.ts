/**
 * Holds the newest result of each open tab in memory, so an export can refer to it by ID.
 * Rows are never written anywhere by this class. A new result of a tab replaces its old one,
 * and a closed tab gives its memory back. Above the memory limit, the results that were not
 * used for the longest time go first.
 */

import type { PackedResult } from "../core/results/resultWork";
import type { Environment } from "../core/environments/environment";

export interface StoredResult {
  readonly result: PackedResult;
  readonly environment: Pick<Environment, "id" | "name" | "type">;
}

/** Room for several of the largest results that the app accepts. */
export const MAX_STORED_BYTES = 256 * 1024 * 1024;

export class ResultStore {
  /** By tab. A Map keeps the order of use: the first one was used the longest time ago. */
  private readonly items = new Map<string, { readonly id: string; readonly item: StoredResult }>();

  constructor(private readonly maxBytes = MAX_STORED_BYTES) {}

  /** Gives the IDs of the results of other tabs that had to go. The newest result always stays. */
  put(tabId: string, id: string, item: StoredResult): readonly string[] {
    this.items.delete(tabId);
    this.items.set(tabId, { id, item });
    const dropped: string[] = [];
    let total = [...this.items.values()].reduce((sum, s) => sum + s.item.result.bytes.byteLength, 0);
    for (const [tab, stored] of this.items) {
      if (total <= this.maxBytes || tab === tabId) break;
      this.items.delete(tab);
      total -= stored.item.result.bytes.byteLength;
      dropped.push(stored.id);
    }
    return dropped;
  }

  get(id: string): StoredResult | undefined {
    for (const [tab, stored] of this.items) {
      if (stored.id !== id) continue;
      this.items.delete(tab);
      this.items.set(tab, stored);
      return stored.item;
    }
    return undefined;
  }

  dropTab(tabId: string): void {
    this.items.delete(tabId);
  }
}
