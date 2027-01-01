import { directWork } from "../../src/core/results/resultWork";
import { createAssistantStore } from "../../src/shell/assistantStore";
import { createThemeStore } from "../../src/shell/themeStore";
import { createPreferencesStore } from "../../src/shell/preferencesStore";
import { createSsoSessions } from "../../src/shell/ssoSessions";
import { createMetadataStore } from "../../src/shell/metadataStore";
import { describe, expect, it } from "vitest";
import type { HttpTransport } from "../../src/core/bip/client";
import { createHistoryService } from "../../src/core/history/history";
import type { CredentialStore } from "../../src/shell/credentialStore";
import { createAutosaveStore } from "../../src/shell/autosaveStore";
import { createFakeWorkspace } from "../helpers/fakeWorkspace";
import { createEnvironmentStore } from "../../src/shell/environmentStore";
import { createHandlers } from "../../src/shell/handlers";
import { createSessionStore } from "../../src/shell/sessionStore";
import { MemoryFs } from "../helpers/memoryFs";
import { createMemoryHistoryStore } from "../helpers/memoryHistory";

const SECRET = "Sup3r-Secret-Value";
const environment = {
  name: "Dev",
  type: "dev" as const,
  tenantUrl: "https://tenant.example.com",
  reportPath: "/Custom/Test/Report.xdo",
  username: "test.user",
  authMode: "password" as const,
};

function setup(opts: { credentialsFail?: boolean; deleteFails?: boolean; stuck?: string } = {}) {
  const sent: string[] = [];
  const fs = new MemoryFs();
  const passwords = new Map<string, string>();
  const credentials: CredentialStore = {
    getPassword: (id) => (opts.credentialsFail === true ? Promise.reject(new Error("vault locked")) : Promise.resolve(passwords.get(id) ?? null)),
    setPassword: (id, p) => {
      if (opts.credentialsFail === true) return Promise.reject(new Error(`vault locked for ${p}`));
      passwords.set(id, p);
      return Promise.resolve();
    },
    deletePassword: (id) => {
      if (opts.credentialsFail === true || opts.deleteFails === true || opts.stuck === id) return Promise.reject(new Error("vault locked"));
      return Promise.resolve(passwords.delete(id));
    },
    listIds: () => (opts.credentialsFail === true ? Promise.reject(new Error("vault locked")) : Promise.resolve([...passwords.keys()])),
  };
  const metadata = createMetadataStore(fs, "C:\\data");
  let n = 0;
  const environments = createEnvironmentStore(fs, "C:\\data", () => `env-${String((n += 1))}`);
  const transport: HttpTransport = { post: (request) => { sent.push(request.url); return Promise.reject(new Error("no network in these tests")); } };
  const handlers = createHandlers({
    environments,
    credentials,
    transport,
    work: directWork,
    history: createHistoryService(createMemoryHistoryStore(), { nowIso: () => "2026-12-15T10:00:00.000Z" }),
    files: fs,
    exportWriter: { write: () => Promise.resolve() },
    dialogs: { chooseSavePath: () => Promise.resolve(null), chooseOpenPath: () => Promise.resolve(null), chooseFolder: () => Promise.resolve(null) },
    workspace: createFakeWorkspace(),
    historySettings: { save: () => Promise.resolve(true) },
    metadata,
    sso: createSsoSessions({ openWindow: () => Promise.resolve({ ok: true }), makeTransport: () => ({ post: () => Promise.reject(new Error("unused")) }), clearPartition: () => Promise.resolve(), newPartition: () => "p1" }),
    assistant: createAssistantStore(fs, "C:\\data"),
    preferences: createPreferencesStore(fs, "C:\\data"),
    themes: createThemeStore(fs, "C:\\data"),
    watchThemes: () => undefined,
    openFolder: () => Promise.resolve(),
    closeWindow: () => undefined,
    setWindowColours: () => undefined,
    updates: { currentVersion: "0.0.0", fetchReleases: () => Promise.reject(new Error("no network in these tests")) },
    openExternal: () => Promise.resolve(),
    clipboard: { writeText: () => Promise.resolve(), readText: () => Promise.resolve("") },
    watcher: { watchFolder: () => undefined },
    autosave: createAutosaveStore(fs, "C:\\data"),
    session: createSessionStore(fs, "C:\\data"),
    clock: { nowIso: () => "2026-12-15T10:00:00.000Z" },
    newId: () => "res1",
    nowMs: () => 0,
  });
  return { handlers, environments, passwords, sent, fs, metadata, ready: environments.load() };
}

describe("environment handlers", () => {
  it("lists nothing at first, then each environment with whether a password is saved", async () => {
    const s = setup();
    await s.ready;
    const empty = await s.handlers.listEnvironments({});
    expect(empty.ok && empty.value.environments).toEqual([]);

    const saved = await s.handlers.saveEnvironment({ environment });
    expect(saved.ok && saved.value.environment).toMatchObject({ id: "env-1", name: "Dev", hasPassword: false });
    await s.handlers.setPassword({ environmentId: "env-1", password: SECRET });
    const list = await s.handlers.listEnvironments({});
    expect(list.ok && list.value.environments.map((e) => [e.id, e.hasPassword])).toEqual([["env-1", true]]);
  });

  it("never returns a password, only the flag", async () => {
    const s = setup();
    await s.ready;
    await s.handlers.saveEnvironment({ environment });
    await s.handlers.setPassword({ environmentId: "env-1", password: SECRET });
    const everything = JSON.stringify([await s.handlers.listEnvironments({}), await s.handlers.saveEnvironment({ environment: { ...environment, id: "env-1" } })]);
    expect(everything).not.toContain(SECRET);
  });

  it("never writes the password to environments.json", async () => {
    const s = setup();
    await s.ready;
    await s.handlers.saveEnvironment({ environment });
    await s.handlers.setPassword({ environmentId: "env-1", password: SECRET });
    for (const text of s.fs.files.values()) expect(text).not.toContain(SECRET);
  });

  it("refuses to store a password for an environment that does not exist", async () => {
    const s = setup();
    await s.ready;
    const r = await s.handlers.setPassword({ environmentId: "ghost", password: SECRET });
    expect(!r.ok && r.error.kind).toBe("not_found");
    expect(s.passwords.size).toBe(0);
  });

  it("removes the password when the tenant server changes, so it is never sent to the new one", async () => {
    const s = setup();
    await s.ready;
    await s.handlers.saveEnvironment({ environment });
    await s.handlers.setPassword({ environmentId: "env-1", password: SECRET });
    const moved = await s.handlers.saveEnvironment({ environment: { ...environment, id: "env-1", tenantUrl: "https://other.example.com" } });
    expect(moved.ok && moved.value.environment).toMatchObject({ tenantUrl: "https://other.example.com", hasPassword: false });
    expect(s.passwords.size).toBe(0);
    const test = await s.handlers.testConnection({ requestId: "t1", environmentId: "env-1" });
    expect(!test.ok && test.error).toMatchObject({ kind: "auth", message: expect.stringContaining("No password is saved") as unknown });
    expect(s.sent).toEqual([]);
  });

  it("keeps the password when only other fields, or the path of the address, change", async () => {
    const s = setup();
    await s.ready;
    await s.handlers.saveEnvironment({ environment });
    await s.handlers.setPassword({ environmentId: "env-1", password: SECRET });
    const r = await s.handlers.saveEnvironment({ environment: { ...environment, id: "env-1", name: "Dev 2", tenantUrl: "https://TENANT.example.com/" } });
    expect(r.ok && r.value.environment.hasPassword).toBe(true);
  });

  it("does not change the address when the password cannot be removed", async () => {
    const s = setup({ deleteFails: true });
    await s.ready;
    await s.handlers.saveEnvironment({ environment });
    await s.handlers.setPassword({ environmentId: "env-1", password: SECRET });
    const r = await s.handlers.saveEnvironment({ environment: { ...environment, id: "env-1", tenantUrl: "https://other.example.com" } });
    expect(!r.ok && r.error.kind).toBe("credential_store");
    expect(s.environments.get("env-1")?.tenantUrl).toBe(environment.tenantUrl);
  });

  it("puts the password back when the new address could not be saved", async () => {
    const s = setup();
    await s.ready;
    await s.handlers.saveEnvironment({ environment });
    await s.handlers.setPassword({ environmentId: "env-1", password: SECRET });
    const r = await s.handlers.saveEnvironment({ environment: { ...environment, id: "env-1", tenantUrl: "https://other.example.com", reportPath: "not a report path" } });
    expect(r.ok).toBe(false);
    expect(s.passwords.get("env-1")).toBe(SECRET);
    expect(s.environments.get("env-1")?.tenantUrl).toBe(environment.tenantUrl);
  });

  it("clears a saved password", async () => {
    const s = setup();
    await s.ready;
    await s.handlers.saveEnvironment({ environment });
    await s.handlers.setPassword({ environmentId: "env-1", password: SECRET });
    expect((await s.handlers.clearPassword({ environmentId: "env-1" })).ok).toBe(true);
    expect(s.passwords.size).toBe(0);
  });

  it("deletes the environment and its password together", async () => {
    const s = setup();
    await s.ready;
    await s.handlers.saveEnvironment({ environment });
    await s.handlers.setPassword({ environmentId: "env-1", password: SECRET });
    expect((await s.handlers.deleteEnvironment({ environmentId: "env-1" })).ok).toBe(true);
    expect(s.environments.list()).toEqual([]);
    expect(s.passwords.size).toBe(0);
    const again = await s.handlers.deleteEnvironment({ environmentId: "env-1" });
    expect(!again.ok && again.error.kind).toBe("not_found");
  });

  it("forgets the saved table names of a deleted environment", async () => {
    const s = setup();
    await s.ready;
    await s.handlers.saveEnvironment({ environment });
    await s.metadata.saveApplication("env-1", { id: "hcm", loadedAt: "2026-12-15T10:00:00.000Z", tables: ["A_T"] });
    await s.metadata.saveColumns("env-1", "A_T", ["C"]);
    await s.handlers.deleteEnvironment({ environmentId: "env-1" });
    expect(await s.metadata.loadApplications("env-1")).toEqual([]);
    expect(await s.metadata.loadColumns("env-1", "A_T")).toBeNull();
  });

  it("deletes all environments, their backups and names, and every saved password, those of other copies too", async () => {
    const s = setup();
    await s.ready;
    await s.handlers.saveEnvironment({ environment });
    await s.handlers.saveEnvironment({ environment: { ...environment, name: "Test" } });
    await s.handlers.setPassword({ environmentId: "env-1", password: SECRET });
    s.passwords.set("env-of-another-copy", SECRET);
    await s.metadata.saveApplication("env-1", { id: "hcm", loadedAt: "2026-12-15T10:00:00.000Z", tables: ["A_T"] });
    expect(await s.handlers.deleteAllEnvironments({})).toEqual({ ok: true, value: { environments: 2, passwords: 2, passwordsLeft: 0 } });
    expect(s.environments.list()).toEqual([]);
    expect(s.passwords.size).toBe(0);
    expect(await s.metadata.loadApplications("env-1")).toEqual([]);
    expect([...s.fs.files.values()].join("\n")).not.toContain("tenant.example.com");
    // Nothing is left to delete, and that is not a failure.
    expect(await s.handlers.deleteAllEnvironments({})).toEqual({ ok: true, value: { environments: 0, passwords: 0, passwordsLeft: 0 } });
  });

  it("goes on when Windows does not delete one password, and says how many are left", async () => {
    const s = setup({ stuck: "b" });
    await s.ready;
    for (const id of ["a", "b", "c"]) s.passwords.set(id, SECRET);
    expect(await s.handlers.deleteAllEnvironments({})).toEqual({ ok: true, value: { environments: 0, passwords: 2, passwordsLeft: 1 } });
    expect([...s.passwords.keys()]).toEqual(["b"]);
  });

  it("deletes no password when the environments cannot be deleted", async () => {
    const s = setup();
    await s.ready;
    await s.handlers.saveEnvironment({ environment });
    await s.handlers.setPassword({ environmentId: "env-1", password: SECRET });
    s.fs.failNext("writeTextSynced", "environments.json", 99);
    expect(await s.handlers.deleteAllEnvironments({})).toMatchObject({ ok: false, error: { kind: "io" } });
    expect(s.environments.list()).toHaveLength(1);
    expect(s.passwords.size).toBe(1);
  });

  it("says that only the passwords are left when Credential Manager does not answer", async () => {
    const s = setup({ credentialsFail: true });
    await s.ready;
    await s.handlers.saveEnvironment({ environment });
    const answer = await s.handlers.deleteAllEnvironments({});
    expect(answer).toMatchObject({ ok: false, error: { kind: "credential_store" } });
    expect(JSON.stringify(answer)).not.toContain("locked");
    expect(s.environments.list()).toEqual([]);
  });

  it("reports a credential-store problem generically, without the password or the reason", async () => {
    const s = setup({ credentialsFail: true });
    await s.ready;
    await s.handlers.saveEnvironment({ environment });
    const r = await s.handlers.setPassword({ environmentId: "env-1", password: SECRET });
    expect(!r.ok && r.error.kind).toBe("credential_store");
    expect(JSON.stringify(r)).not.toContain(SECRET);
    expect(JSON.stringify(r)).not.toContain("vault");
  });

  it("still lists environments when the credential store is unavailable, showing no saved password", async () => {
    const s = setup({ credentialsFail: true });
    await s.ready;
    await s.handlers.saveEnvironment({ environment });
    const list = await s.handlers.listEnvironments({});
    expect(list.ok && list.value.environments[0]?.hasPassword).toBe(false);
  });

  it("reports a duplicate name", async () => {
    const s = setup();
    await s.ready;
    await s.handlers.saveEnvironment({ environment });
    const r = await s.handlers.saveEnvironment({ environment });
    expect(!r.ok && r.error.kind).toBe("duplicate_name");
  });
});
