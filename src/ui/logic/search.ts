/** Find, Replace and Mark: the rules that need no editor. */

export type SearchTab = "find" | "replace" | "mark";

export interface SearchOptions {
  readonly matchCase: boolean;
  readonly wholeWord: boolean;
  /** Continue at the other end of the text. */
  readonly wrap: boolean;
}

/** What the card holds. It stays in memory until the app closes, and is never written to a file. */
export interface SearchState {
  readonly tab: SearchTab;
  readonly find: string;
  readonly replaceWith: string;
  readonly options: SearchOptions;
  /** Where the person dragged the card to, in pixels from the top left of the editor. Null: top right. */
  readonly place: { readonly x: number; readonly y: number } | null;
}

export const FIRST_SEARCH: SearchState = { tab: "find", find: "", replaceWith: "", options: { matchCase: false, wholeWord: false, wrap: true }, place: null };

/** A part of the text, as character positions. */
export interface Span {
  readonly start: number;
  readonly end: number;
}
export type Step = { readonly kind: "found"; readonly index: number } | { readonly kind: "none" } | { readonly kind: "end" } | { readonly kind: "start" };

/** The match after the selection (or before it). `matches` are in the order of the text. */
export function stepTo(matches: readonly Span[], selection: Span, backwards: boolean, wrap: boolean): Step {
  if (matches.length === 0) return { kind: "none" };
  if (backwards) {
    const after = matches.findIndex((m) => m.end > selection.start);
    const index = (after < 0 ? matches.length : after) - 1;
    if (index >= 0) return { kind: "found", index };
    return wrap ? { kind: "found", index: matches.length - 1 } : { kind: "start" };
  }
  const index = matches.findIndex((m) => m.start >= selection.end);
  if (index >= 0) return { kind: "found", index };
  return wrap ? { kind: "found", index: 0 } : { kind: "end" };
}

/** The position of the match that is selected, or null. */
export function selectedMatch(matches: readonly Span[], selection: Span): number | null {
  const index = matches.findIndex((m) => m.start === selection.start && m.end === selection.end);
  return index < 0 ? null : index;
}

const occurrences = (count: number): string => `${String(count)} ${count === 1 ? "occurrence" : "occurrences"}`;

export const searchText = {
  badge: (at: number | null, total: number): string => (at === null ? `${String(total)} found` : `${String(at + 1)} of ${String(total)}`),
  count: (count: number): string => (count === 0 ? "No matches found." : `Count: ${occurrences(count)} found.`),
  replaced: (count: number): string => (count === 0 ? "No matches found." : `Replaced ${occurrences(count)}.`),
  marked: (count: number): string => (count === 0 ? "No matches found." : `Marked ${occurrences(count)}.`),
  step: (step: Step): string => (step.kind === "none" ? "No matches found." : step.kind === "end" ? "Reached end of document." : step.kind === "start" ? "Reached start of document." : ""),
} as const;

/** The selected text becomes the text to find, when it is on one line. */
export function textToFind(selected: string): string | null {
  return selected === "" || /[\r\n]/.test(selected) ? null : selected;
}
