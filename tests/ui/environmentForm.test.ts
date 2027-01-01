import { describe, expect, it } from "vitest";
import type { EnvironmentSummary } from "../../src/core/ipc/contracts";
import { checkForm, createdMessage, EMPTY_FORM, environmentOptionLabel, formFromEnvironment, isChanged, losesPassword, testBlocker, testedMessage } from "../../src/ui/logic/environmentForm";
import type { EnvironmentForm } from "../../src/ui/logic/environmentForm";

const good: EnvironmentForm = {
  ...EMPTY_FORM,
  name: " Dev ",
  type: "dev",
  tenantUrl: " https://tenant.example.com ",
  reportPath: "/Custom/Test/Report.xdo",
  username: "test.user",
  authMode: "password" as const,
};
const saved: EnvironmentSummary = {
  id: "env-1",
  name: "Dev",
  type: "dev",
  tenantUrl: "https://tenant.example.com",
  reportPath: "/Custom/Test/Report.xdo",
  username: "test.user",
  authMode: "password" as const,
 
  hasPassword: true,
};

describe("checkForm", () => {
  it("builds a trimmed request from a good form, without an id for a new environment", () => {
    const r = checkForm(good);
    expect(r).toEqual({
      ok: true,
      environment: { name: "Dev", type: "dev", tenantUrl: "https://tenant.example.com", reportPath: "/Custom/Test/Report.xdo", username: "test.user", authMode: "password" as const },
    });
  });
  it("includes the id when editing", () => {
    const r = checkForm(good, "env-1");
    expect(r.ok && r.environment.id).toBe("env-1");
  });
  it("never puts the password in the request", () => {
    const r = checkForm({ ...good, password: "Secret-Test-1" });
    expect(JSON.stringify(r)).not.toContain("Secret-Test-1");
  });
  it("has no default type, so an empty form asks for one", () => {
    const r = checkForm(EMPTY_FORM);
    expect(!r.ok && r.errors.type).toBe("Choose Dev or Prod.");
    expect(!r.ok && Object.keys(r.errors).sort()).toEqual(["name", "reportPath", "tenantUrl", "type", "username"]);
  });
  it.each([
    ["http address", { tenantUrl: "http://tenant.example.com" }, "tenantUrl"],
    ["not an address", { tenantUrl: "tenant" }, "tenantUrl"],
    ["credentials in the address", { tenantUrl: "https://u:p@tenant.example.com" }, "tenantUrl"],
    ["report path without a slash", { reportPath: "Custom/Report.xdo" }, "reportPath"],
    ["Shared Folders prefix", { reportPath: "/Shared Folders/Custom/Report.xdo" }, "reportPath"],
    ["path with ..", { reportPath: "/Custom/../Report.xdo" }, "reportPath"],
    ["My Folders prefix", { reportPath: "/My Folders/Team/Report.xdo" }, "reportPath"],
    ["blank user name", { username: "  " }, "username"],
    ["user name with a colon", { username: "first:last" }, "username"],
    ["blank name", { name: "" }, "name"],
    ["name too long", { name: "x".repeat(101) }, "name"],
  ])("rejects %s", (_n, over, field) => {
    const r = checkForm({ ...good, ...over });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors[field as keyof typeof r.errors]).toBeTruthy();
  });
});

describe("isChanged", () => {
  it("is true for a new environment and false for an untouched saved one", () => {
    expect(isChanged(good, null)).toBe(true);
    expect(isChanged(formFromEnvironment(saved), saved)).toBe(false);
  });
  it("ignores surrounding spaces but notices real edits and a typed password", () => {
    expect(isChanged({ ...formFromEnvironment(saved), name: " Dev " }, saved)).toBe(false);
    expect(isChanged({ ...formFromEnvironment(saved), tenantUrl: "https://other.example.com" }, saved)).toBe(true);
    expect(isChanged({ ...formFromEnvironment(saved), password: "x" }, saved)).toBe(true);
  });
});

describe("testBlocker", () => {
  it("needs valid fields and a password (typed or saved)", () => {
    expect(testBlocker(EMPTY_FORM, null)).toBe("Fill in all the required fields.");
    expect(testBlocker(good, null)).toBe("Enter the password first.");
    expect(testBlocker({ ...good, password: "x" }, null)).toBeNull();
    expect(testBlocker(formFromEnvironment(saved), saved, "env-1")).toBeNull();
    expect(testBlocker(formFromEnvironment({ ...saved, hasPassword: false }), { ...saved, hasPassword: false }, "env-1")).toBe("Enter the password first.");
  });
});

describe("a changed tenant address", () => {
  const moved = { ...formFromEnvironment(saved), tenantUrl: "https://other.example.com" };
  it("needs the password again before a test can start", () => {
    expect(losesPassword(moved, saved)).toBe(true);
    expect(testBlocker(moved, saved, "env-1")).toBe("Enter the password for the new tenant address.");
    expect(testBlocker({ ...moved, password: "x" }, saved, "env-1")).toBeNull();
  });
  it("keeps the password for another path on the same server, and has none to lose without one", () => {
    expect(losesPassword({ ...moved, tenantUrl: `${saved.tenantUrl}/` }, saved)).toBe(false);
    expect(losesPassword(moved, { ...saved, hasPassword: false })).toBe(false);
    expect(losesPassword(moved, null)).toBe(false);
  });
});

describe("environmentOptionLabel", () => {
  it("names the type in text", () => {
    expect(environmentOptionLabel({ name: "Client A", type: "prod" })).toBe("Client A (PROD)");
  });
});

describe("sign-in methods and a report that does not exist yet", () => {
  it("keeps Basic Auth and Basic Auth (legacy) apart, and both need a user name", () => {
    for (const authMode of ["basic", "password"] as const) {
      const r = checkForm({ ...good, authMode });
      expect(r.ok && r.environment.authMode).toBe(authMode);
      expect(checkForm({ ...good, authMode, username: "" }).ok).toBe(false);
      expect(testBlocker({ ...good, authMode, password: "" }, null)).toBe("Enter the password first.");
    }
  });
  it("needs a report path, except when the report is about to be created", () => {
    const form = { ...good, reportPath: "" };
    expect(checkForm(form)).toMatchObject({ ok: false, errors: { reportPath: expect.stringContaining("create the report") as string } });
    expect(checkForm(form, undefined, true)).toMatchObject({ ok: true, environment: { reportPath: "" } });
    expect(checkForm({ ...form, reportPath: "bad" }, undefined, true).ok).toBe(false);
  });
});

describe("the messages under Test connection", () => {
  it("says if the connection works", () => {
    expect(testedMessage("HR", { ok: true, durationMs: 1234 })).toBe('The connection to "HR" works. The report answered in 1.2 s. The settings are saved.');
    expect(testedMessage("HR", { ok: false, message: "Check the network." })).toBe('The connection to "HR" does not work. Check the network.');
  });
  it("says where the report is, and asks for Save only when the path is new", () => {
    const reportPath = "/Custom/SQL Sight/R.xdo";
    expect(createdMessage({ ok: true, reportPath, savedPath: "" })).toBe(`SQL Sight has created the report at ${reportPath}, and the connection works. The report path is updated. Select Save to keep it.`);
    expect(createdMessage({ ok: true, reportPath, savedPath: reportPath })).not.toContain("Save");
    expect(createdMessage({ ok: false, message: "No access." })).toBe("The report is not ready to use. No access.");
  });
  it("still takes an environment that an earlier version saved as Test", () => {
    expect(checkForm({ ...good, type: "test" }).ok).toBe(true);
  });
});

describe("browser sign-in form", () => {
  const sso = { ...good, authMode: "sso" as const, username: "" };
  it("needs no user name or password and saves no user name", () => {
    const r = checkForm(sso);
    expect(r.ok && r.environment).toMatchObject({ authMode: "sso", username: "" });
    expect(testBlocker(sso, null)).toBeNull();
  });
  it("still needs a user name for password sign-in", () => {
    expect(checkForm({ ...good, username: " " }).ok).toBe(false);
  });
  it("drops a typed user name when the method is switched, so nothing stale is saved", () => {
    const r = checkForm({ ...good, authMode: "password" });
    expect(r.ok && r.environment.authMode).toBe("password");
    const s = checkForm({ ...sso, username: "left.over" });
    expect(s.ok && s.environment.username).toBe("");
  });
});
