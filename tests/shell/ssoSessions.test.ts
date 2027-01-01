import { describe, expect, it } from "vitest";
import type { HttpTransport } from "../../src/core/bip/client";
import { createSsoSessions } from "../../src/shell/ssoSessions";
import type { SignInOutcome } from "../../src/shell/ssoSessions";

const target = { id: "env-1", tenantUrl: "https://tenant.example.com" };

function make(outcomes: SignInOutcome[] = [{ ok: true }], name = "p") {
  const log: string[] = [];
  let count = 0;
  let release: (() => void) | null = null;
  const sessions = createSsoSessions({
    openWindow: (_t, partition, resumed) => {
      log.push(`${resumed ? "resume" : "open"} ${partition}`);
      const next = outcomes.shift() ?? { ok: true };
      return new Promise<SignInOutcome>((resolve) => {
        release = () => { resolve(next); };
      });
    },
    makeTransport: (partition): HttpTransport => ({ post: () => Promise.reject(new Error(partition)) }),
    clearPartition: (partition) => {
      log.push(`clear ${partition}`);
      return Promise.resolve();
    },
    newPartition: () => `${name}${String((count += 1))}`,
  });
  return { sessions, log, finish: () => { release?.(); } };
}

describe("sso sessions", () => {
  it("starts signed out", () => {
    const { sessions } = make();
    expect(sessions.state("env-1")).toBeNull();
    expect(sessions.states()).toEqual([]);
  });

  it("is signed in after the window ends well, and uses a fresh partition", async () => {
    const { sessions, log, finish } = make();
    const pending = sessions.signIn(target);
    finish();
    expect(await pending).toEqual({ ok: true });
    expect(sessions.state("env-1")).toBe("unchecked");
    expect(log).toEqual(["open p1"]);
  });

  it("stays signed out and clears the partition when the window fails", async () => {
    const { sessions, log, finish } = make([{ ok: false, kind: "failed", message: "no" }]);
    const pending = sessions.signIn(target);
    finish();
    expect(await pending).toEqual({ ok: false, kind: "failed", message: "no" });
    expect(sessions.state("env-1")).toBeNull();
    expect(log).toEqual(["open p1", "clear p1"]);
  });

  it("keeps a working session when a new sign-in window is closed early", async () => {
    const { sessions, log, finish } = make([{ ok: true }, { ok: false, kind: "cancelled", message: "closed" }]);
    let p = sessions.signIn(target);
    finish();
    await p;
    sessions.confirm("env-1");
    p = sessions.signIn(target);
    finish();
    expect(await p).toMatchObject({ ok: false, kind: "cancelled" });
    expect(sessions.state("env-1")).toBe("signed_in");
    expect(log).toEqual(["open p1", "open p2", "clear p2"]);
  });

  it("continues a session that worked and then ended, also after a closed window, but only until that fails", async () => {
    const { sessions, log, finish } = make([{ ok: true }, { ok: false, kind: "cancelled", message: "closed" }, { ok: true }, { ok: true }]);
    const signIn = async (): Promise<void> => { const p = sessions.signIn(target); finish(); await p; };
    await signIn();
    sessions.confirm("env-1");
    sessions.markExpired("env-1");
    await signIn();
    expect(sessions.state("env-1")).toBe("expired");
    await signIn();
    expect(sessions.state("env-1")).toBe("unchecked");
    sessions.markExpired("env-1");
    await signIn();
    expect(log).toEqual(["open p1", "resume p1", "resume p1", "open p2", "clear p1"]);
  });

  it("refuses a second window for the same environment while one is open", async () => {
    const { sessions, finish } = make();
    const first = sessions.signIn(target);
    const second = await sessions.signIn(target);
    expect(second).toMatchObject({ ok: false, kind: "busy" });
    finish();
    await first;
  });

  it("keeps an expired session expired when a new sign-in fails, and replaces it when one works", async () => {
    const { sessions, log, finish } = make([{ ok: true }, { ok: false, kind: "blocked", message: "x" }, { ok: true }]);
    let p = sessions.signIn(target);
    finish();
    await p;
    sessions.markExpired("env-1");
    expect(sessions.state("env-1")).toBe("expired");
    p = sessions.signIn(target);
    finish();
    await p;
    expect(sessions.state("env-1")).toBe("expired");
    p = sessions.signIn(target);
    finish();
    await p;
    expect(sessions.state("env-1")).toBe("unchecked");
    expect(log).toEqual(["open p1", "open p2", "clear p2", "open p3", "clear p1"]);
  });

  it("signs out: forgets the session and clears its partition", async () => {
    const { sessions, log, finish } = make();
    const p = sessions.signIn(target);
    finish();
    await p;
    await sessions.signOut("env-1");
    expect(sessions.state("env-1")).toBeNull();
    expect(log).toEqual(["open p1", "clear p1"]);
    await sessions.signOut("env-1");
    expect(log).toHaveLength(2);
  });

  it("does not bring back a session when the person signs out while the window is open", async () => {
    const { sessions, log, finish } = make();
    const p = sessions.signIn(target);
    await sessions.signOut("env-1");
    finish();
    expect(await p).toMatchObject({ ok: false, kind: "cancelled" });
    expect(sessions.state("env-1")).toBeNull();
    expect(log).toEqual(["open p1", "clear p1"]);
    // The next sign-in is not affected.
    const next = sessions.signIn(target);
    finish();
    expect(await next).toEqual({ ok: true });
  });

  it("clears a continued session again when the person signs out while its window is open", async () => {
    const { sessions, log, finish } = make([{ ok: true }, { ok: true }]);
    let p = sessions.signIn(target);
    finish();
    await p;
    sessions.confirm("env-1");
    sessions.markExpired("env-1");
    p = sessions.signIn(target);
    await sessions.signOut("env-1");
    finish();
    expect(await p).toMatchObject({ ok: false, kind: "cancelled" });
    expect(sessions.states()).toEqual([]);
    expect(log).toEqual(["open p1", "resume p1", "clear p1", "clear p1"]);
  });

  it("refuses a session that would be written to disk, before any window opens", async () => {
    const { sessions, log } = make([], "persist:p");
    await expect(sessions.signIn(target)).rejects.toThrow("must stay in memory");
    await expect(sessions.signIn(target)).rejects.toThrow("must stay in memory");
    expect(log).toEqual([]);
  });

  it("gives a transport tied to the signed-in partition, and one that always fails when signed out", async () => {
    const { sessions, finish } = make();
    const req = { url: "https://tenant.example.com/x", headers: {}, body: "", signal: new AbortController().signal };
    await expect(sessions.transport("env-1").post(req)).rejects.toThrow("Not signed in");
    const p = sessions.signIn(target);
    finish();
    await p;
    await expect(sessions.transport("env-1").post(req)).rejects.toThrow("p1");
    expect(sessions.transport("env-1")).toBe(sessions.transport("env-1"));
  });

  it("keeps environments apart", async () => {
    const { sessions, finish } = make();
    const p = sessions.signIn(target);
    finish();
    await p;
    expect(sessions.state("env-2")).toBeNull();
    sessions.markExpired("env-2");
    expect(sessions.states()).toEqual([{ environmentId: "env-1", state: "unchecked" }]);
  });
});
