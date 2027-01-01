import { describe, expect, it } from "vitest";
import { validateEnvironmentsFile } from "../../../src/core/environments/environment";
import { findForbiddenKey } from "../../../src/core/storage/jsonStore";

const env = {
  id: "env-dev",
  name: "Dev",
  type: "dev",
  tenantUrl: "https://tenant.example.com",
  reportPath: "/Custom/Folder/Proxy.xdo",
  username: "svc.user",
  authMode: "password" as const,
};
const file = (over: object = {}, e: object = env) => ({ schemaVersion: 1, environments: [{ ...e, ...over }] });

describe("environments file", () => {
  it("accepts a good file and an empty list", () => {
    expect(validateEnvironmentsFile(file()).ok).toBe(true);
    expect(validateEnvironmentsFile({ schemaVersion: 1, environments: [] }).ok).toBe(true);
  });
  it("still opens an older file whose report path is refused at a run, so that the list stays readable", () => {
    expect(validateEnvironmentsFile(file({ reportPath: "/Custom//Proxy.xdo" })).ok).toBe(true);
  });
  it("carries no password field and refuses one", () => {
    const r = validateEnvironmentsFile(file({ password: "x" }));
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error("unreachable");
    expect(r.message).toMatch(/unexpected field "password"/);
    const ok = validateEnvironmentsFile(file());
    expect(ok.ok && findForbiddenKey(ok.value)).toBeNull();
  });
  it.each([
    ["no type", { type: undefined }],
    ["unknown type", { type: "staging" }],
    ["bad id", { id: "a b" }],
    ["empty id", { id: "" }],
    ["http tenant", { tenantUrl: "http://tenant.example.com" }],
    ["tenant with credentials", { tenantUrl: "https://u:p@tenant.example.com" }],
    ["not a url", { tenantUrl: "tenant" }],
    ["report path with shared folders", { reportPath: "/Shared Folders/Custom/x.xdo" }],
    ["report path without slash", { reportPath: "Custom/x.xdo" }],
    ["empty username", { username: " " }],
    ["name empty", { name: "" }],
    ["extra field", { note: "x" }],
  ])("rejects %s", (_n, over) => {
    expect(validateEnvironmentsFile(file(over)).ok).toBe(false);
  });
  it.each([
    ["wrong version", { schemaVersion: 2, environments: [] }],
    ["no list", { schemaVersion: 1 }],
    ["list not an array", { schemaVersion: 1, environments: {} }],
    ["extra top-level field", { schemaVersion: 1, environments: [], token: "x" }],
    ["duplicate ids", { schemaVersion: 1, environments: [env, env] }],
    ["too many", { schemaVersion: 1, environments: Array.from({ length: 51 }, (_, i) => ({ ...env, id: `e${String(i)}` })) }],
    ["not an object", [] as unknown],
    ["null", null],
  ])("rejects a file with %s", (_n, f) => {
    expect(validateEnvironmentsFile(f).ok).toBe(false);
  });
  it("names the environment that has the problem", () => {
    const r = validateEnvironmentsFile({ schemaVersion: 1, environments: [env, { ...env, id: "e2", username: " " }] });
    expect(!r.ok && r.message).toMatch(/^Environment 2:/);
  });
});

describe("environments file: retired limits", () => {
  it("still reads a file saved when each environment had its own row limit and timeout, and drops them", () => {
    const r = validateEnvironmentsFile(file({ maxRows: 1000, timeoutSeconds: 60 }));
    expect(r.ok).toBe(true);
    expect(r.ok && Object.keys(r.value.environments[0] ?? {}).sort()).toEqual(["authMode", "id", "name", "reportPath", "tenantUrl", "type", "username"]);
  });
});

describe("environments file: browser sign-in", () => {
  it("still reads a file saved by an early build that kept a list of sign-in hosts", () => {
    const r = validateEnvironmentsFile(file({ ssoHosts: ["login.example.com"] }, env));
    expect(r.ok && r.value.environments[0]).not.toHaveProperty("ssoHosts");
  });
  const sso = { ...env, authMode: "sso" as const, username: "" };
  it("accepts a browser sign-in environment with no user name", () => {
    expect(validateEnvironmentsFile(file({}, sso)).ok).toBe(true);
  });
  it("reads a file from before browser sign-in existed as password sign-in", () => {
    const old = Object.fromEntries(Object.entries(env).filter(([key]) => key !== "authMode"));
    const r = validateEnvironmentsFile(file({}, old));
    expect(r.ok && r.value.environments[0]?.authMode).toBe("password");
  });
  it.each([
    ["password sign-in with no user name", { username: " " }, env],
    ["an unknown sign-in method", { authMode: "magic" }, env],
  ])("refuses %s", (_name, over, base) => {
    expect(validateEnvironmentsFile(file(over, base)).ok).toBe(false);
  });
});
