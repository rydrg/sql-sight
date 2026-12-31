import { formatCount } from "./format";
import { useSyncExternalStore } from "react";

/** What the status bar shows about the text in the editor, like the counters in Notepad++. Counts only, never the text. */
export interface EditorStats {
  /** Characters in the whole text, line breaks included. */
  readonly length: number;
  readonly lines: number;
  /** The cursor (the end of the selection that moves), counted from 1. */
  readonly line: number;
  readonly column: number;
  /** Characters and lines in the selection; both 0 with nothing selected. */
  readonly selectedChars: number;
  readonly selectedLines: number;
}

const number = (n: number): string => formatCount(n);

/** The two groups of the status bar: size of the text, and where the cursor is. */
export function describeStats(stats: EditorStats): { readonly size: string; readonly position: string } {
  const selected = stats.selectedChars > 0 ? `Sel ${number(stats.selectedChars)} (${number(stats.selectedLines)} ${stats.selectedLines === 1 ? "line" : "lines"})` : "Sel 0";
  return {
    size: `Length ${number(stats.length)}   Lines ${number(stats.lines)}`,
    position: `Ln ${number(stats.line)}, Col ${number(stats.column)}   ${selected}`,
  };
}

// A small store of its own, so a cursor move redraws only the status bar and not the whole app.
let current: EditorStats | null = null;
const listeners = new Set<() => void>();

/** The editor reports here; null when no editor is shown. */
export function publishEditorStats(next: EditorStats | null): void {
  const same =
    current !== null &&
    next !== null &&
    current.length === next.length &&
    current.lines === next.lines &&
    current.line === next.line &&
    current.column === next.column &&
    current.selectedChars === next.selectedChars &&
    current.selectedLines === next.selectedLines;
  if (same || (current === null && next === null)) return;
  current = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The latest numbers from the editor, or null. */
export function useEditorStats(): EditorStats | null {
  return useSyncExternalStore(subscribe, () => current);
}
