import { describe, expect, it } from "vitest";
import type { QueryResult } from "../../src/core/bip/rowset";
import { elapsedSeconds, IDLE, reduceRun, shownResult, summarizeResult } from "../../src/ui/logic/runState";
import type { RunState } from "../../src/ui/logic/runState";

const result: QueryResult = { columns: ["A"], rows: [["1"], ["2"]], truncated: false };
const environment = { id: "env-1", name: "Production", type: "prod" as const };
const running: RunState = { status: "running", requestId: "r1", environment, startedAtMs: 1000, previous: null };

describe("reduceRun", () => {
  it("starts from idle and records when it started", () => {
    expect(reduceRun(IDLE, { type: "start", requestId: "r1", environment, nowMs: 1000 })).toEqual(running);
  });
  it("does not start a second run while one is running", () => {
    expect(reduceRun(running, { type: "start", requestId: "r2", environment, nowMs: 2000 })).toBe(running);
  });
  it("finishes with the result of the current run", () => {
    const s = reduceRun(running, { type: "succeed", requestId: "r1", resultId: "res1", result, durationMs: 1800 });
    expect(s).toEqual({ status: "done", environment, resultId: "res1", result, durationMs: 1800, exportable: true });
  });
  it("ignores answers for another request", () => {
    expect(reduceRun(running, { type: "succeed", requestId: "old", resultId: "x", result, durationMs: 1 })).toBe(running);
    expect(reduceRun(running, { type: "fail", requestId: "old", kind: "network", message: "m" })).toBe(running);
  });
  it("ignores answers when nothing is running", () => {
    expect(reduceRun(IDLE, { type: "succeed", requestId: "r1", resultId: "x", result, durationMs: 1 })).toBe(IDLE);
  });
  it("records a failure with its kind and message", () => {
    expect(reduceRun(running, { type: "fail", requestId: "r1", kind: "timeout", message: "Too slow." })).toEqual({ status: "failed", kind: "timeout", message: "Too slow.", previous: null });
  });
  it("shows a cancelled run as cancelled, not as an error", () => {
    expect(reduceRun(running, { type: "fail", requestId: "r1", kind: "cancelled", message: "Cancelled." })).toEqual({ status: "cancelled", previous: null });
  });
  it("lets a new run start after a failure or a result", () => {
    const failed = reduceRun(running, { type: "fail", requestId: "r1", kind: "x", message: "m" });
    expect(reduceRun(failed, { type: "start", requestId: "r2", environment, nowMs: 5 }).status).toBe("running");
  });
  it("keeps the last result on the screen until a new one arrives", () => {
    const first = reduceRun(running, { type: "succeed", requestId: "r1", resultId: "res1", result, durationMs: 1 });
    const again = reduceRun(first, { type: "start", requestId: "r2", environment, nowMs: 5 });
    expect(shownResult(again)).toBe(first);
    const failed = reduceRun(again, { type: "fail", requestId: "r2", kind: "database", message: "ORA-00942" });
    expect(shownResult(failed)).toBe(first);
    expect(shownResult(reduceRun(reduceRun(failed, { type: "start", requestId: "r3", environment, nowMs: 6 }), { type: "fail", requestId: "r3", kind: "cancelled", message: "" }))).toBe(first);
    expect(shownResult(reduceRun(again, { type: "succeed", requestId: "r2", resultId: "res2", result, durationMs: 1 }))).toMatchObject({ resultId: "res2" });
    expect(shownResult(IDLE)).toBeNull();
  });
  it("marks a result that can no longer be exported, also behind a later failure", () => {
    const first = reduceRun(running, { type: "succeed", requestId: "r1", resultId: "res1", result, durationMs: 1 });
    expect(reduceRun(first, { type: "dropped", resultIds: ["other"] })).toBe(first);
    expect(shownResult(reduceRun(first, { type: "dropped", resultIds: ["res1"] }))).toMatchObject({ exportable: false, result });
    const again = reduceRun(first, { type: "start", requestId: "r2", environment, nowMs: 5 });
    expect(reduceRun(again, { type: "dropped", resultIds: ["res1"] })).toMatchObject({ status: "running", previous: { exportable: false } });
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
