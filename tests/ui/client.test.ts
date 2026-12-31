import { describe, expect, it } from "vitest";
import { IPC_CHANNELS } from "../../src/core/ipc/contracts";
import type { IpcApi } from "../../src/core/ipc/contracts";
import { createClient } from "../../src/ui/client";

const okBridge = (): IpcApi => {
  const calls: unknown[] = [];
  const bridge = {
    getSession: (request: unknown) => {
      calls.push(request);
      return Promise.resolve({ ok: true, value: null });
    },
  } as unknown as IpcApi;
  return Object.assign(bridge, { calls });
};

describe("createClient", () => {
  it("passes the request through and returns the bridge's answer", async () => {
    const bridge = okBridge();
    const client = createClient(bridge);
    const answer = await client.getSession({});
    expect(answer).toEqual({ ok: true, value: null });
    expect((bridge as unknown as { calls: unknown[] }).calls).toEqual([{}]);
  });

  it("exposes exactly the channels the contracts define", () => {
    expect(Object.keys(createClient(undefined)).sort()).toEqual(
      Object.keys(IPC_CHANNELS).sort(),
    );
  });

  it("returns an unavailable failure, not an exception, when the bridge is missing", async () => {
    const answer = await createClient(undefined).getSession({});
    expect(answer.ok).toBe(false);
    if (!answer.ok) expect(answer.error.kind).toBe("unavailable");
  });

  it("turns a rejected call into a generic failure without leaking the reason", async () => {
    const bridge = { getSession: () => Promise.reject(new Error("secret detail C:\\Users\\x")) } as unknown as IpcApi;
    const answer = await createClient(bridge).getSession({});
    expect(answer.ok).toBe(false);
    if (!answer.ok) {
      expect(answer.error.kind).toBe("internal");
      expect(answer.error.message).not.toContain("secret");
    }
  });

  it("turns a synchronous throw into a failure too", async () => {
    const bridge = {
      getSession: () => {
        throw new Error("boom");
      },
    } as unknown as IpcApi;
    const answer = await createClient(bridge).getSession({});
    expect(answer.ok).toBe(false);
  });
});
