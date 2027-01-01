import { describe, expect, it } from "vitest";
import { decodeBase64Utf8 } from "../../../src/core/util/base64";
import { env, envelope, ROWS, setup } from "../../helpers/handlers";

describe("testConnection and loadMetadata", () => {
  it("tests the connection with a trivial query", async () => {
    const s = setup();
    const r = await s.handlers.testConnection({ requestId: "t1", environmentId: "env-dev" });
    expect(r.ok).toBe(true);
    const b64 = /<pub:item>([A-Za-z0-9+/=]{20,})<\/pub:item>/.exec(s.requests[0]?.body ?? "")?.[1] ?? "";
    expect(decodeBase64Utf8(b64)).toMatch(/^SELECT 1 AS ok FROM dual/);
    expect(s.store.rows).toHaveLength(0);
  });
  it("lists names from the first column, and passes the table name as a bound text value", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 200, body: envelope("<ROWSET><ROW><C>ID</C></ROW><ROW><C>NAME</C></ROW></ROWSET>") }) });
    const r = await s.handlers.loadMetadata({ requestId: "m1", environmentId: "env-dev", scope: "columns", table: "per_all_people_f" });
    expect(r).toEqual({ ok: true, value: { names: ["ID", "NAME"] } });
    const b64 = /<pub:item>([A-Za-z0-9+/=]{20,})<\/pub:item>/.exec(s.requests[0]?.body ?? "")?.[1] ?? "";
    expect(decodeBase64Utf8(b64)).toContain("table_name = 'PER_ALL_PEOPLE_F'");
  });
});

describe("Browser sign-in", () => {
  const ssoEnv = env({ authMode: "sso", username: "" });
  const run = { requestId: "r1", environmentId: "env-dev", tabId: "tab-1", sql: "SELECT 1 FROM dual", binds: {} };

  it("creates the report only after signing in, never with the legacy sign-in, and returns its path", async () => {
    const ask = { requestId: "p1", environmentId: "env-dev", place: "custom" as const };
    const legacy = setup();
    expect(await legacy.handlers.publishReport(ask)).toMatchObject({ ok: false, error: { kind: "invalid" } });
    expect(legacy.requests).toEqual([]);

    const events: string[] = [];
    const s = setup({
      environment: { ...ssoEnv, reportPath: "" },
      diagnostics: (event, fields) => { events.push(`${event} ${JSON.stringify(fields)}`); },
      ssoRespond: (r) => Promise.resolve({ status: 200, body: r.url.endsWith("/servlet/catalog") ? '<input id="_sTkn" value="SECRETTOKEN">' : ROWS }),
    });
    expect(await s.handlers.publishReport(ask)).toMatchObject({ ok: false, error: { kind: "auth" } });
    expect(s.ssoRequests).toEqual([]);
    const early = await s.handlers.runQuery(run);
    expect(early.ok).toBe(false);
    await s.handlers.signIn({ environmentId: "env-dev" });
    expect(await s.handlers.runQuery(run)).toMatchObject({ ok: false, error: { message: expect.stringContaining("no report yet") as string } });
    expect(await s.handlers.publishReport(ask)).toMatchObject({ ok: true, value: { reportPath: "/Custom/SQL Sight/SQLSight_Report_v1.xdo" } });
    expect(events.join()).toContain("report.publish.end");
    expect(events.join()).not.toMatch(/SECRETTOKEN|Custom\//);
  });

  it("refuses to run before signing in, without sending anything", async () => {
    const s = setup({ environment: ssoEnv });
    const r = await s.handlers.runQuery(run);
    expect(!r.ok && r.error.kind).toBe("auth");
    expect(!r.ok && r.error.message).toContain("Sign in");
    expect(s.ssoRequests).toEqual([]);
    expect(s.requests).toEqual([]);
  });

  it("opens the window with the tenant, then queries through the session with no password or login header", async () => {
    const s = setup({ environment: ssoEnv, password: null });
    expect(await s.handlers.signIn({ environmentId: "env-dev" })).toEqual({ ok: true, value: null });
    expect(s.windows).toEqual([{ partition: "sso-1", tenantUrl: "https://tenant.example.com" }]);
    const r = await s.handlers.runQuery(run);
    expect(r.ok).toBe(true);
    expect(s.requests).toEqual([]);
    expect(s.ssoRequests).toHaveLength(1);
    const sent = s.ssoRequests[0];
    expect(sent?.headers).not.toHaveProperty("Authorization");
    expect(sent?.url).toBe("https://tenant.example.com/xmlpserver/Custom/Test/Report.xdo");
    expect(sent?.body).not.toMatch(/user|password/i);
  });

  it("reports signed in, then expired when the tenant answers with a login page, then asks again", async () => {
    const s = setup({ environment: ssoEnv, ssoRespond: () => Promise.resolve({ status: 200, body: "<!DOCTYPE html><html><head><title>Sign in</title></head></html>" }) });
    await s.handlers.signIn({ environmentId: "env-dev" });
    expect(await s.handlers.getSignInStatus({})).toEqual({ ok: true, value: { statuses: [{ environmentId: "env-dev", state: "unchecked" }] } });
    const r = await s.handlers.runQuery(run);
    expect(!r.ok && r.error.kind).toBe("auth");
    expect(!r.ok && r.error.message).toContain("Sign in again");
    expect(await s.handlers.getSignInStatus({})).toEqual({ ok: true, value: { statuses: [{ environmentId: "env-dev", state: "expired" }] } });
  });

  it("says signed in only after a request worked", async () => {
    const s = setup({ environment: ssoEnv, ssoRespond: () => Promise.resolve({ status: 200, body: ROWS }) });
    await s.handlers.signIn({ environmentId: "env-dev" });
    expect((await s.handlers.runQuery(run)).ok).toBe(true);
    expect(await s.handlers.getSignInStatus({})).toEqual({ ok: true, value: { statuses: [{ environmentId: "env-dev", state: "signed_in" }] } });
  });

  it("does not end the sign-in when only the report is refused", async () => {
    const s = setup({ environment: ssoEnv, ssoRespond: () => Promise.resolve({ status: 302, body: "", redirectPath: "/xmlpserver/deny.jsp" }) });
    await s.handlers.signIn({ environmentId: "env-dev" });
    const r = await s.handlers.runQuery(run);
    expect(!r.ok && r.error.kind).toBe("permission");
    expect(await s.handlers.getSignInStatus({})).toEqual({ ok: true, value: { statuses: [{ environmentId: "env-dev", state: "unchecked" }] } });
  });

  it.each([
    ["a redirect to the identity provider", { status: 302, body: "" }],
    ["an unauthorised answer", { status: 401, body: "" }],
  ])("treats %s as an expired sign-in", async (_name, response) => {
    const s = setup({ environment: ssoEnv, ssoRespond: () => Promise.resolve(response) });
    await s.handlers.signIn({ environmentId: "env-dev" });
    const r = await s.handlers.runQuery(run);
    expect(!r.ok && r.error.kind).toBe("auth");
  });

  it("passes a blocked or failed sign-in on as a plain message and stays signed out", async () => {
    const message = "The sign-in tried to go to idp.other.test, which is not on the allowed list.";
    const s = setup({ environment: ssoEnv, signInOutcome: { ok: false, kind: "blocked", message } });
    const r = await s.handlers.signIn({ environmentId: "env-dev" });
    expect(r).toEqual({ ok: false, error: { kind: "blocked", message } });
    expect(await s.handlers.getSignInStatus({})).toEqual({ ok: true, value: { statuses: [] } });
    expect(s.cleared).toEqual(["sso-1"]);
  });

  it("signs out: forgets the session and clears its cookies", async () => {
    const s = setup({ environment: ssoEnv });
    await s.handlers.signIn({ environmentId: "env-dev" });
    expect(await s.handlers.signOut({ environmentId: "env-dev" })).toEqual({ ok: true, value: null });
    expect(s.cleared).toEqual(["sso-1"]);
    expect((await s.handlers.getSignInStatus({})).ok).toBe(true);
    const r = await s.handlers.runQuery(run);
    expect(!r.ok && r.error.kind).toBe("auth");
  });

  it("clears the old session after a second sign-in succeeds", async () => {
    const s = setup({ environment: ssoEnv });
    await s.handlers.signIn({ environmentId: "env-dev" });
    await s.handlers.signIn({ environmentId: "env-dev" });
    expect(s.cleared).toEqual(["sso-1"]);
    await s.handlers.runQuery(run);
    expect(s.windows.map((w) => w.partition)).toEqual(["sso-1", "sso-2"]);
  });

  it("does not open a sign-in window for a password environment, or an unknown one", async () => {
    const s = setup();
    const r = await s.handlers.signIn({ environmentId: "env-dev" });
    expect(!r.ok && r.error.kind).toBe("invalid");
    expect(s.windows).toEqual([]);
    const missing = await s.handlers.signIn({ environmentId: "nope" });
    expect(!missing.ok && missing.error.kind).toBe("not_found");
  });

  it("does not let password environments touch the browser session", async () => {
    const s = setup();
    await s.handlers.runQuery(run);
    expect(s.requests).toHaveLength(1);
    expect(s.requests[0]?.headers["Authorization"]).toMatch(/^Basic /);
    expect(s.ssoRequests).toEqual([]);
  });
});
