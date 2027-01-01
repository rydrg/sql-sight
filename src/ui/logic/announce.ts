import type { RunState } from "./runState";

/**
 * What a screen reader says when a run changes, or null for nothing. Short, and once for each change:
 * the seconds counter and the rows are on the screen, but they are not read out.
 */
export function runAnnouncement(before: RunState, now: RunState): string | null {
  if (before === now) return null;
  switch (now.status) {
    case "idle":
      return null;
    case "running":
      return before.status === "running" && before.requestId === now.requestId ? null : now.query.label === null ? "Query started" : `Query started. ${now.query.label}`;
    case "cancelled":
      return "Query stopped";
    case "failed":
      return "Query failed";
    case "done": {
      const count = now.result.rows.length;
      const seconds = (now.durationMs / 1000).toFixed(1);
      const limit = now.result.truncated ? ". The row limit was reached" : "";
      return `${String(count)} ${count === 1 ? "row" : "rows"} in ${seconds} ${seconds === "1.0" ? "second" : "seconds"}${limit}`;
    }
  }
}
