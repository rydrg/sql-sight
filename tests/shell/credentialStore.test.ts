import { describe, expect, it } from "vitest";
import { createCredentialStore, CREDENTIAL_SERVICE, MAX_PASSWORD_CHARS, type KeyringEntry } from "../../src/shell/credentialStore";

function fakeKeyring() {
  const vault = new Map<string, string>();
  const seen: string[] = [];
  const make = (service: string, account: string): KeyringEntry => {
    seen.push(service);
    const key = `${service}/${account}`;
    return {
      getPassword: () => vault.get(key) ?? null,
      setPassword: (p) => {
        vault.set(key, p);
      },
      deletePassword: () => vault.delete(key),
    };
  };
  const search = (service: string) => [...vault].filter(([key]) => key.startsWith(`${service}/`)).map(([key, password]) => ({ account: key.slice(service.length + 1), password }));
  return { vault, seen, store: createCredentialStore(make, search) };
}

describe("credential store", () => {
  it("saves, reads and deletes by environment id, under one service name", async () => {
    const k = fakeKeyring();
    expect(await k.store.getPassword("env-dev")).toBeNull();
    await k.store.setPassword("env-dev", "pw-1");
    await k.store.setPassword("env-test", "pw-2");
    expect(await k.store.getPassword("env-dev")).toBe("pw-1");
    expect(await k.store.getPassword("env-test")).toBe("pw-2");
    expect(await k.store.deletePassword("env-dev")).toBe(true);
    expect(await k.store.deletePassword("env-dev")).toBe(false);
    expect(await k.store.getPassword("env-dev")).toBeNull();
    expect(new Set(k.seen)).toEqual(new Set([CREDENTIAL_SERVICE]));
  });
  it.each(["", "a b", "a/b", "..\\x", "x".repeat(65), "é"])("refuses environment id %j", async (id) => {
    const k = fakeKeyring();
    await expect(k.store.getPassword(id)).rejects.toThrow(RangeError);
    await expect(k.store.setPassword(id, "x")).rejects.toThrow(RangeError);
    await expect(k.store.deletePassword(id)).rejects.toThrow(RangeError);
    expect(k.vault.size).toBe(0);
  });
  it("lists the IDs of its own service only, and never the passwords", async () => {
    const k = fakeKeyring();
    await k.store.setPassword("env-dev", "pw-1");
    k.vault.set("SQLSight/env-of-another-copy", "pw-2");
    k.vault.set("SQLSight/not an id", "pw-3");
    k.vault.set("OtherApp/env-x", "pw-4");
    expect(await k.store.listIds()).toEqual(["env-dev", "env-of-another-copy"]);
  });
  it("refuses empty and over-long passwords", async () => {
    const k = fakeKeyring();
    await expect(k.store.setPassword("e", "")).rejects.toThrow(RangeError);
    await expect(k.store.setPassword("e", "x".repeat(MAX_PASSWORD_CHARS + 1))).rejects.toThrow(RangeError);
    await k.store.setPassword("e", "x".repeat(MAX_PASSWORD_CHARS));
    expect(k.vault.size).toBe(1);
  });
});
