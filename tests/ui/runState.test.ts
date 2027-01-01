import { describe, expect, it } from "vitest";
import type { QueryResult } from "../../src/core/bip/rowset";
import { elapsedSeconds, IDLE, reduceRun, reduceRuns, shownResult, summarizeResult } from "../../src/ui/logic/runState";
import type { Runs, RunState } from "../../src/ui/logic/runState";

const result: QueryResult = { columns: ["A"], rows: [["1"], ["2"]], truncated: false };
const environment = { id: "env-1", name: "Production", type: "prod" as const };
const query = { sql: "select 1 from a", label: "Statement 1 of 2" };
const running: RunState = { status: "running", query, requestId: "r1", environment, startedAtMs: 1000 };

describe("reduceRun", () => {
  it("starts from idle and records when it started", () => {
    expect(reduceRun(IDLE, { type: "start", query, requestId: "r1", environment, nowMs: 1000 })).toEqual(running);
  });
  it("does not start a second run while one is running", () => {
    expect(reduceRun(running, { type: "start", query, requestId: "r2", environment, nowMs: 2000 })).toBe(running);
  });
  it("finishes with the result of the current run", () => {
    const s = reduceRun(running, { type: "succeed", requestId: "r1", resultId: "res1", result, durationMs: 1800 });
    expect(s).toEqual({ status: "done", query, environment, resultId: "res1", result, durationMs: 1800, exportable: true });
  });
  it("ignores answers for another request", () => {
    expect(reduceRun(running, { type: "succeed", requestId: "old", resultId: "x", result, durationMs: 1 })).toBe(running);
    expect(reduceRun(running, { type: "fail", requestId: "old", kind: "network", message: "m" })).toBe(running);
  });
  it("ignores answers when nothing is running", () => {
    expect(reduceRun(IDLE, { type: "succeed", requestId: "r1", resultId: "x", result, durationMs: 1 })).toBe(IDLE);
  });
  it("records a failure with its kind and message", () => {
    expect(reduceRun(running, { type: "fail", requestId: "r1", kind: "timeout", message: "Too slow." })).toEqual({ status: "failed", query, kind: "timeout", message: "Too slow." });
  });
  it("shows a cancelled run as cancelled, not as an error", () => {
    expect(reduceRun(running, { type: "fail", requestId: "r1", kind: "cancelled", message: "Cancelled." })).toEqual({ status: "cancelled" });
  });
  it("lets a new run start after a failure or a result", () => {
    const failed = reduceRun(running, { type: "fail", requestId: "r1", kind: "x", message: "m" });
    expect(reduceRun(failed, { type: "start", query, requestId: "r2", environment, nowMs: 5 }).status).toBe("running");
  });
  it("shows only the rows of the last run", () => {
    const first = reduceRun(running, { type: "succeed", requestId: "r1", resultId: "res1", result, durationMs: 1 });
    expect(shownResult(first)).toBe(first);
    const again = reduceRun(first, { type: "start", query, requestId: "r2", environment, nowMs: 5 });
    expect(shownResult(again)).toBeNull();
    expect(shownResult(reduceRun(again, { type: "fail", requestId: "r2", kind: "database", message: "ORA-00942" }))).toBeNull();
    expect(shownResult(reduceRun(again, { type: "fail", requestId: "r2", kind: "cancelled", message: "" }))).toBeNull();
    expect(shownResult(reduceRun(again, { type: "succeed", requestId: "r2", resultId: "res2", result, durationMs: 1 }))).toMatchObject({ resultId: "res2" });
    expect(shownResult(IDLE)).toBeNull();
  });
  it("marks a result that can no longer be exported", () => {
    const first = reduceRun(running, { type: "succeed", requestId: "r1", resultId: "res1", result, durationMs: 1 });
    expect(reduceRun(first, { type: "dropped", resultIds: ["other"] })).toBe(first);
    expect(shownResult(reduceRun(first, { type: "dropped", resultIds: ["res1"] }))).toMatchObject({ exportable: false, result });
    expect(reduceRun(running, { type: "dropped", resultIds: ["res1"] })).toBe(running);
  });
  it("clears back to idle", () => {
    expect(reduceRun(running, { type: "clear" })).toBe(IDLE);
  });
});

describe("elapsedSeconds", () => {
  it("counts whole seconds while running and is zero otherwise", () => {
    expect(elapsedSeconds(running, 13_999)).toBe(12);
    expect(elapsedSeconds(running, 500)).toBe(0);
    expect(elapsedSeconds(IDLE, 99_999)).toBe(0);
  });
});

describe("summarizeResult", () => {
  it("says row or rows and the duration", () => {
    expect(summarizeResult(result, 1800)).toBe("2 rows in 1.8 s");
    expect(summarizeResult({ columns: ["A"], rows: [["1"]], truncated: false }, 50)).toBe("1 row in 0.1 s");
    expect(summarizeResult({ columns: [], rows: [], truncated: false }, 0)).toBe("0 rows in 0.0 s");
  });
});

describe("the runs of all tabs", () => {
  const start = (docId: string, requestId: string) => ({ docId, event: { type: "start" as const, query, requestId, environment, nowMs: 1000 } });
  const succeed = (docId: string, requestId: string, resultId: string) => ({ docId, event: { type: "succeed" as const, requestId, resultId, result, durationMs: 1 } });
  const two = [start("a", "r1"), start("b", "r2"), succeed("a", "r1", "res1"), succeed("b", "r2", "res2")].reduce<Runs>(reduceRuns, {});

  it("changes only the tab that the event is for", () => {
    const next = reduceRuns(two, start("a", "r3"));
    expect(next["a"]?.status).toBe("running");
    expect(next["b"]).toBe(two["b"]);
  });
  it("forgets a closed tab, and a late answer for it brings no rows back", () => {
    const closed = reduceRuns(reduceRuns(two, start("a", "r3")), { docId: "a", drop: true });
    expect(Object.keys(closed)).toEqual(["b"]);
    expect(reduceRuns(closed, succeed("a", "r3", "res3"))["a"]?.status).not.toBe("done");
  });
  it("marks the results that the shell gave up, and keeps the others exportable", () => {
    const next = reduceRuns(two, { dropped: ["res1"] });
    expect(next["a"]).toMatchObject({ status: "done", exportable: false, result });
    expect(next["b"]).toMatchObject({ exportable: true });
  });
  it("gives the same object when nothing changed, so the page is not drawn again", () => {
    expect(reduceRuns(two, succeed("a", "old", "x"))).toBe(two);
  });
});
