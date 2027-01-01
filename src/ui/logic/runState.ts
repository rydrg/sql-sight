/**
 * The state of one tab's query run: idle, running, finished with a result,
 * failed, or cancelled. A pure reducer. Answers that arrive for a run that is no
 * longer the current one (the person pressed Stop, or started another) are
 * ignored, so a late answer can never overwrite a newer one.
 *
 * Result rows are held here in memory only, for the results grid and exports.
 */

import { formatCount } from "./format";
import type { QueryResult } from "../../core/bip/rowset";
import type { RunQuery } from "../../core/sql/statements";
import type { EnvironmentType } from "../../core/environments/environment";

/** The environment a run was started on. Kept with the run: the tab can be moved to another environment afterwards. */
export interface RunEnvironment {
  readonly id: string;
  readonly name: string;
  readonly type: EnvironmentType;
}

/** A result on the screen. */
export interface DoneRun {
  readonly status: "done";
  readonly query: RunQuery;
  readonly environment: RunEnvironment;
  readonly resultId: string;
  readonly result: QueryResult;
  readonly durationMs: number;
  /** False when the shell gave up its copy to save memory. The rows stay on the screen. */
  readonly exportable: boolean;
}

/** Only the last run is shown: when a run starts, the rows of the one before it go. */
export type RunState =
  | { readonly status: "idle" }
  | { readonly status: "running"; readonly query: RunQuery; readonly requestId: string; readonly environment: RunEnvironment; readonly startedAtMs: number }
  | DoneRun
  | { readonly status: "failed"; readonly query: RunQuery; readonly kind: string; readonly message: string }
  | { readonly status: "cancelled" };

/** The rows on the screen, if the last run gave any. */
export function shownResult(state: RunState): DoneRun | null {
  return state.status === "done" ? state : null;
}

export const IDLE: RunState = { status: "idle" };

export type RunEvent =
  | { readonly type: "start"; readonly query: RunQuery; readonly requestId: string; readonly environment: RunEnvironment; readonly nowMs: number }
  | { readonly type: "succeed"; readonly requestId: string; readonly resultId: string; readonly result: QueryResult; readonly durationMs: number }
  | { readonly type: "fail"; readonly requestId: string; readonly kind: string; readonly message: string }
  | { readonly type: "dropped"; readonly resultIds: readonly string[] }
  | { readonly type: "clear" };

export function reduceRun(state: RunState, event: RunEvent): RunState {
  switch (event.type) {
    case "start":
      // Only one run per tab at a time.
      return state.status === "running" ? state : { status: "running", query: event.query, requestId: event.requestId, environment: event.environment, startedAtMs: event.nowMs };
    case "succeed":
      if (state.status !== "running" || state.requestId !== event.requestId) return state;
      return { status: "done", query: state.query, environment: state.environment, resultId: event.resultId, result: event.result, durationMs: event.durationMs, exportable: true };
    case "fail":
      if (state.status !== "running" || state.requestId !== event.requestId) return state;
      return event.kind === "cancelled" ? { status: "cancelled" } : { status: "failed", query: state.query, kind: event.kind, message: event.message };
    case "dropped":
      return state.status === "done" && state.exportable && event.resultIds.includes(state.resultId) ? { ...state, exportable: false } : state;
    case "clear":
      return IDLE;
  }
}

/** The run of each tab, by the ID of the tab. */
export type Runs = Readonly<Record<string, RunState>>;
export type RunsAction = { readonly dropped: readonly string[] } | { readonly docId: string; readonly event: RunEvent } | { readonly docId: string; readonly drop: true };

export function reduceRuns(runs: Runs, action: RunsAction): Runs {
  if ("dropped" in action) {
    return Object.fromEntries(Object.entries(runs).map(([id, run]) => [id, reduceRun(run, { type: "dropped", resultIds: action.dropped })]));
  }
  if ("drop" in action) {
    return Object.fromEntries(Object.entries(runs).filter(([id]) => id !== action.docId));
  }
  const next = reduceRun(runs[action.docId] ?? IDLE, action.event);
  return next === runs[action.docId] ? runs : { ...runs, [action.docId]: next };
}

/** Seconds a run has been going, for the "Running for 12 s" text. */
export function elapsedSeconds(state: RunState, nowMs: number): number {
  return state.status === "running" ? Math.max(0, Math.floor((nowMs - state.startedAtMs) / 1000)) : 0;
}

/** One line for a finished run: "250 rows in 1.8 s". */
export function summarizeResult(result: QueryResult, durationMs: number): string {
  const count = result.rows.length;
  const rows = `${formatCount(count)} ${count === 1 ? "row" : "rows"}`;
  return `${rows} in ${(durationMs / 1000).toFixed(1)} s`;
}
