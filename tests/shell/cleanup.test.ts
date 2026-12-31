import { describe, expect, it } from "vitest";
import { forgetSavedPasswords } from "../../src/shell/cleanup";
import { createCredentialStore } from "../../src/shell/credentialStore";
import type { KeyringEntry } from "../../src/shell/credentialStore";

function fakeVault(saved: string[], failing: string[] = []) {
  const deleted: string[] = [];
  const store = createCredentialStore((service, account): KeyringEntry => ({
    getPassword: () => null,
    setPassword: () => undefined,
    deletePassword: () => {
      if (failing.includes(account)) throw new Error("vault locked");
      deleted.push(`${service}/${account}`);
      return saved.includes(account);
    },
  }), () => []);
  return { store, deleted };
}

describe("forgetSavedPasswords", () => {
  it("removes the saved password of each environment and counts them", async () => {
    const { store, deleted } = fakeVault(["env-1", "env-3"]);
    expect(await forgetSavedPasswords(["env-1", "env-2", "env-3"], store)).toEqual({ removed: 2, failed: 0 });
    expect(deleted).toEqual(["SQLSight/env-1", "SQLSight/env-2", "SQLSight/env-3"]);
  });
  it("keeps going when one entry fails or an ID is not valid", async () => {
    const { store, deleted } = fakeVault(["a", "c"], ["b"]);
    expect(await forgetSavedPasswords(["a", "b", "../bad id", "c"], store)).toEqual({ removed: 2, failed: 2 });
    expect(deleted).toEqual(["SQLSight/a", "SQLSight/c"]);
  });
  it("does nothing with no environments", async () => {
    const { store, deleted } = fakeVault([]);
    expect(await forgetSavedPasswords([], store)).toEqual({ removed: 0, failed: 0 });
    expect(deleted).toEqual([]);
  });
});
