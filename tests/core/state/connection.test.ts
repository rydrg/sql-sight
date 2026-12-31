import { describe, expect, it } from "vitest";
import {
  canRunQueries,
  INITIAL_CONNECTION,
  reduceConnection,
  type ConnectionEvent,
  type ConnectionState,
} from "../../../src/core/state/connection";

function run(events: ConnectionEvent[], from: ConnectionState = INITIAL_CONNECTION): ConnectionState {
  return events.reduce((s, e) => reduceConnection(s, e).state, from);
}
const connect: ConnectionEvent = { type: "connect", environmentId: "env-dev" };

describe("connection state machine", () => {
  it("signs in", () => {
    const s = run([connect, { type: "auth_succeeded", attempt: 1 }]);
    expect(s).toMatchObject({ status: "ready", environmentId: "env-dev", attempt: 1, message: null });
    expect(canRunQueries(s)).toBe(true);
  });
  it("only allows queries when ready", () => {
    expect(canRunQueries(INITIAL_CONNECTION)).toBe(false);
    expect(canRunQueries(run([connect]))).toBe(false);
    expect(canRunQueries(run([connect, { type: "auth_succeeded", attempt: 1 }, { type: "session_expired" }]))).toBe(false);
  });
  it("returns to disconnected with the reason when sign-in fails", () => {
    const s = run([connect, { type: "auth_failed", attempt: 1, message: "Wrong user name or password." }]);
    expect(s).toMatchObject({ status: "disconnected", message: "Wrong user name or password." });
  });
  it("cancel ends an attempt, and a late answer is ignored", () => {
    const cancelled = run([connect, { type: "cancel" }]);
    expect(cancelled.status).toBe("disconnected");
    const late = reduceConnection(cancelled, { type: "auth_succeeded", attempt: 1 });
    expect(late.accepted).toBe(false);
    expect(late.state.status).toBe("disconnected");
  });
  it("ignores an answer from an older attempt", () => {
    const second = run([connect, { type: "cancel" }, connect]);
    expect(second.attempt).toBe(2);
    expect(reduceConnection(second, { type: "auth_succeeded", attempt: 1 }).accepted).toBe(false);
    expect(reduceConnection(second, { type: "auth_failed", attempt: 1, message: "x" }).accepted).toBe(false);
    expect(reduceConnection(second, { type: "auth_succeeded", attempt: 2 }).state.status).toBe("ready");
  });
  it("expires from ready and signs in again", () => {
    const expired = run([connect, { type: "auth_succeeded", attempt: 1 }, { type: "session_expired" }]);
    expect(expired.status).toBe("expired");
    expect(expired.message).toMatch(/expired/i);
    const again = run([{ type: "connect", environmentId: "env-dev" }, { type: "auth_succeeded", attempt: 2 }], expired);
    expect(again.status).toBe("ready");
  });
  it("can switch environment from ready", () => {
    const s = run([connect, { type: "auth_succeeded", attempt: 1 }, { type: "connect", environmentId: "env-test" }]);
    expect(s).toMatchObject({ status: "authenticating", environmentId: "env-test", attempt: 2 });
  });
  it("disconnect clears the environment", () => {
    const s = run([connect, { type: "auth_succeeded", attempt: 1 }, { type: "disconnect" }]);
    expect(s).toMatchObject({ status: "disconnected", environmentId: null });
  });
  const rejectedCases: [string, ConnectionEvent[], ConnectionEvent][] = [
    ["connect while authenticating", [connect], connect],
    ["connect with a blank environment", [], { type: "connect", environmentId: " " }],
    ["expire when not ready", [connect], { type: "session_expired" }],
    ["cancel when not authenticating", [], { type: "cancel" }],
    ["disconnect when disconnected", [], { type: "disconnect" }],
    ["success without an attempt", [], { type: "auth_succeeded", attempt: 0 }],
  ];
  it.each(rejectedCases)("rejects %s and leaves the state unchanged", (_n, setup, event) => {
    const before = run(setup);
    const t = reduceConnection(before, event);
    expect(t.accepted).toBe(false);
    expect(t.state).toBe(before);
  });
  it("never exposes anything beyond the declared fields", () => {
    expect(Object.keys(run([connect])).sort()).toEqual(["attempt", "environmentId", "message", "status"]);
  });
});
