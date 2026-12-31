import { describe, expect, it } from "vitest";
import { IPC_CHANNELS, type IpcApi, type IpcChannelName } from "../../src/core/ipc/contracts";
import { registerIpc, type IpcMainLike } from "../../src/shell/ipcRegistration";

interface Ev {
  readonly trusted: boolean;
}
type Listener = (event: Ev, ...args: unknown[]) => unknown;

function fakeIpc() {
  const listeners = new Map<string, Listener>();
  const ipc: IpcMainLike<Ev> = {
    handle: (channel, listener) => {
      listeners.set(channel, listener);
    },
    removeHandler: (channel) => {
      listeners.delete(channel);
    },
  };
  const send = (name: IpcChannelName, event: Ev, ...args: unknown[]) => {
    const l = listeners.get(IPC_CHANNELS[name]);
    if (l === undefined) throw new Error("no handler");
    return l(event, ...args) as Promise<unknown>;
  };
  return { ipc, listeners, send };
}

function fakeApi() {
  const calls: { name: string; request: unknown }[] = [];
  const mk = (name: string) => (request: unknown) => {
    calls.push({ name, request });
    return Promise.resolve({ ok: true, value: null });
  };
  const api = Object.fromEntries(Object.keys(IPC_CHANNELS).map((n) => [n, mk(n)])) as unknown as IpcApi;
  return { api, calls };
}
const trusted: Ev = { trusted: true };
const isTrusted = (e: Ev): boolean => e.trusted;

describe("registerIpc", () => {
  it("registers every channel and removes them again", () => {
    const f = fakeIpc();
    const off = registerIpc(f.ipc, fakeApi().api, isTrusted);
    expect([...f.listeners.keys()].sort()).toEqual(Object.values(IPC_CHANNELS).sort());
    off();
    expect(f.listeners.size).toBe(0);
  });
  it("runs the handler with the validated request", async () => {
    const f = fakeIpc();
    const a = fakeApi();
    registerIpc(f.ipc, a.api, isTrusted);
    expect(await f.send("cancelQuery", trusted, { requestId: "r1" })).toEqual({ ok: true, value: null });
    expect(a.calls).toEqual([{ name: "cancelQuery", request: { requestId: "r1" } }]);
  });
  it("refuses an untrusted sender before looking at the message", async () => {
    const f = fakeIpc();
    const a = fakeApi();
    registerIpc(f.ipc, a.api, isTrusted);
    expect(await f.send("cancelQuery", { trusted: false }, { requestId: "r1" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
    expect(a.calls).toHaveLength(0);
  });
  it.each([[[]], [[{ requestId: "r1" }, "extra"]]])("refuses the wrong number of arguments %j", async (args) => {
    const f = fakeIpc();
    const a = fakeApi();
    registerIpc(f.ipc, a.api, isTrusted);
    expect(await f.send("cancelQuery", trusted, ...args)).toMatchObject({ ok: false, error: { kind: "invalid_request" } });
    expect(a.calls).toHaveLength(0);
  });
  it("refuses a message that fails validation and logs which field, not to the person", async () => {
    const f = fakeIpc();
    const a = fakeApi();
    const logged: string[] = [];
    registerIpc(f.ipc, a.api, isTrusted, (channel, reason) => { logged.push(`${channel}: ${reason}`); });
    const r = await f.send("runQuery", trusted, { requestId: "r1", environmentId: "e", sql: "select 1", binds: {}, password: "x" });
    expect(r).toMatchObject({ ok: false, error: { kind: "invalid_request" } });
    expect((r as { error: { message: string } }).error.message).toBe("SQL Sight had an internal problem. Try again.");
    expect(logged).toEqual([expect.stringMatching(/^runQuery: .*unexpected field "password"/)]);
    const long = await f.send("runQuery", trusted, { requestId: "r1", environmentId: "e", tabId: "t", sql: "x".repeat(200_000), binds: {} });
    expect((long as { error: { message: string } }).error.message).toMatch(/^The query is too long/);
    expect(a.calls).toHaveLength(0);
  });
  it("hides the text of an unexpected error", async () => {
    const f = fakeIpc();
    const a = fakeApi();
    (a.api as unknown as Record<string, unknown>)["cancelQuery"] = () => Promise.reject(new Error("EACCES C:\\secret\\path S3cret"));
    registerIpc(f.ipc, a.api, isTrusted);
    const r = await f.send("cancelQuery", trusted, { requestId: "r1" });
    expect(r).toMatchObject({ ok: false, error: { kind: "internal" } });
    expect(JSON.stringify(r)).not.toMatch(/secret|S3cret|EACCES/);
  });
  it("hides the text of a synchronous throw too", async () => {
    const f = fakeIpc();
    const a = fakeApi();
    (a.api as unknown as Record<string, unknown>)["cancelQuery"] = () => {
      throw new Error("sync secret");
    };
    registerIpc(f.ipc, a.api, isTrusted);
    expect(JSON.stringify(await f.send("cancelQuery", trusted, { requestId: "r1" }))).not.toContain("secret");
  });
});
