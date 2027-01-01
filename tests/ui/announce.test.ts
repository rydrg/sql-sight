import { describe, expect, it } from "vitest";
import { runAnnouncement } from "../../src/ui/logic/announce";
import { deletedAllMessage } from "../../src/ui/logic/environmentForm";
import { IDLE } from "../../src/ui/logic/runState";
import type { RunState } from "../../src/ui/logic/runState";

const environment = { id: "env-1", name: "Dev", type: "dev" as const };
const query = { sql: "select 1 from a", label: null };
const running: RunState = { status: "running", query, requestId: "r1", environment, startedAtMs: 0 };
const done = (rows: number, durationMs: number, truncated = false): RunState => ({ status: "done", query, environment, resultId: "x", exportable: true, durationMs, result: { columns: ["A"], rows: Array.from({ length: rows }, () => ["1"]), truncated } });

describe("runAnnouncement", () => {
  it("says each change once, in few words", () => {
    expect(runAnnouncement(IDLE, running)).toBe("Query started");
    expect(runAnnouncement(IDLE, { ...running, query: { ...query, label: "Statement 2 of 3" } })).toBe("Query started. Statement 2 of 3");
    expect(runAnnouncement(running, done(200, 900))).toBe("200 rows in 0.9 seconds");
    expect(runAnnouncement(running, done(1, 1000))).toBe("1 row in 1.0 second");
    expect(runAnnouncement(running, done(50, 1200, true))).toBe("50 rows in 1.2 seconds. The row limit was reached");
    expect(runAnnouncement(running, { status: "cancelled" })).toBe("Query stopped");
    expect(runAnnouncement(running, { status: "failed", query, kind: "oracle", message: "ORA-00942" })).toBe("Query failed");
  });
  it("says nothing when nothing changed", () => {
    expect(runAnnouncement(running, running)).toBeNull();
    expect(runAnnouncement(running, { ...running })).toBeNull();
    expect(runAnnouncement(running, IDLE)).toBeNull();
  });
});

describe("deletedAllMessage", () => {
  it("counts, and says what to do about passwords that are left", () => {
    expect(deletedAllMessage({ environments: 1, passwords: 2, passwordsLeft: 0 })).toBe("SQL Sight deleted 1 environment and 2 passwords.");
    expect(deletedAllMessage({ environments: 0, passwords: 0, passwordsLeft: 1 })).toContain("It could not delete 1 password. Open Windows Credential Manager");
  });
});
