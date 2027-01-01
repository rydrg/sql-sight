export type ToastKind = "ok" | "error" | "info";

/** Most toasts on screen at once; older ones make way for newer ones. */
export const MAX_TOASTS = 4;

/** How long a toast stays. A problem stays until the person closes it (-1). */
export function durationMs(kind: ToastKind, text = ""): number {
  if (kind === "error") return -1;
  // A long message needs more time to read.
  return text.length > 100 ? 10_000 : 5000;
}

/** Fluent's name for the kind: it picks the icon and the colour. */
export function intentOf(kind: ToastKind): "success" | "error" | "info" {
  return kind === "ok" ? "success" : kind;
}

/** The short bold line above the message. */
export function titleOf(kind: ToastKind): string {
  if (kind === "ok") return "Done";
  return kind === "error" ? "Problem" : "Note";
}

/** The same message of the same kind has the same key, so showing it again replaces the older copy. */
export function toastKey(kind: ToastKind, text: string): string {
  return `${kind}:${text}`;
}

/** What a screen reader hears of a long task: each quarter, not each step. */
export function progressAnnouncement(value: number, max: number): string {
  const quarter = max > 0 ? Math.floor((Math.min(value, max) / max) * 4) * 25 : 0;
  return quarter === 0 ? "" : `${String(quarter)}% done`;
}
