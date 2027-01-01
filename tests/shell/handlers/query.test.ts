import { DEFAULT_PREFERENCES } from "../../../src/core/preferences/preferences";
import { unpackResult } from "../../../src/core/results/resultWork";
import { describe, expect, it } from "vitest";
import type { HttpResponse } from "../../../src/core/bip/client";
import { decodeBase64Utf8 } from "../../../src/core/util/base64";
import { ROW_VALUE, faultWithValue, PASSWORD, envelope, ROWS, setup, run } from "../../helpers/handlers";

describe("runQuery", () => {
  it("returns the result, a result id and the duration, and records history", async () => {
    const s = setup();
    const r = await s.handlers.runQuery(run);
    expect(r.ok && r.value.resultId).toBe("res1");
    expect(r.ok && unpackResult(r.value.packed).rows).toEqual([["1", "x"], ["2", "y"]]);
    expect(r.ok && r.value.durationMs).toBe(25);
    expect(s.store.rows).toEqual([{ id: 1, environmentId: "env-dev", tabId: "tab-1", sql: "select a, b from t", rowCount: 2, durationMs: 25, executedAt: "2026-12-15T10:00:00.000Z" }]);
  });
  it("sends the environment's tenant, credentials and the filled-in SQL, but history keeps the placeholders", async () => {
    const s = setup();
    await s.handlers.runQuery({ ...run, sql: "select a from t where n = :n", binds: { n: { type: "text", value: "O'Brien" } } });
    const sent = s.requests[0];
    expect(sent?.url).toBe("https://tenant.example.com/xmlpserver/services/PublicReportService_v11");
    const b64 = /<pub:item>([A-Za-z0-9+/=]{20,})<\/pub:item>/.exec(sent?.body ?? "")?.[1] ?? "";
    expect(decodeBase64Utf8(b64)).toContain("n = 'O''Brien'");
    expect(s.store.rows[0]?.sql).toBe("select a from t where n = :n");
  });
  it("applies the row limit from the editor settings and truncates", async () => {
    const s = setup();
    await s.handlers.savePreferences({ preferences: { ...DEFAULT_PREFERENCES, rowLimit: 1 } });
    const r = await s.handlers.runQuery(run);
    expect(r.ok && unpackResult(r.value.packed).rows).toHaveLength(1);
    expect(r.ok && unpackResult(r.value.packed).truncated).toBe(true);
  });
  it("uses a row limit set for this run instead of the one in the settings", async () => {
    const s = setup();
    const r = await s.handlers.runQuery({ ...run, rowLimit: 1, timeoutSeconds: 5 });
    expect(r.ok && unpackResult(r.value.packed).rows).toHaveLength(1);
    expect(r.ok && unpackResult(r.value.packed).truncated).toBe(true);
    // The next run, without limits, is back on the settings.
    const again = await s.handlers.runQuery({ ...run, requestId: "r2" });
    expect(again.ok && unpackResult(again.value.packed).rows).toHaveLength(2);
  });
  it("fails clearly for an unknown environment", async () => {
    const r = await setup().handlers.runQuery({ ...run, environmentId: "nope" });
    expect(r).toMatchObject({ ok: false, error: { kind: "not_found" } });
  });
  it("reports missing bind values without calling the network", async () => {
    const s = setup();
    const r = await s.handlers.runQuery({ ...run, sql: "select 1 from t where a = :a" });
    expect(r).toMatchObject({ ok: false, error: { kind: "binds" } });
    expect(s.requests).toHaveLength(0);
  });
  it("blocks writes before any network call, and does not record them", async () => {
    const s = setup();
    const r = await s.handlers.runQuery({ ...run, sql: "delete from t" });
    expect(r).toMatchObject({ ok: false, error: { kind: "validation" } });
    expect(s.requests).toHaveLength(0);
    expect(s.store.rows).toHaveLength(0);
  });
  it("blocks a write smuggled through a bind value", async () => {
    const s = setup();
    const r = await s.handlers.runQuery({ ...run, sql: "select 1 from t where a = :a", binds: { a: { type: "text", value: "x'; delete from t; --" } } });
    expect(r.ok).toBe(true);
    const b64 = /<pub:item>([A-Za-z0-9+/=]{20,})<\/pub:item>/.exec(s.requests[0]?.body ?? "")?.[1] ?? "";
    expect(decodeBase64Utf8(b64)).toContain("'x''; delete from t; --'");
  });
  it("reports a missing saved password without leaking anything", async () => {
    const s = setup({ password: null });
    const r = await s.handlers.runQuery(run);
    expect(r).toMatchObject({ ok: false, error: { kind: "auth" } });
    expect(JSON.stringify(r)).not.toContain(PASSWORD);
  });
  it("turns server errors into plain failures and records the attempt", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 500, body: "<x/>" }) });
    const r = await s.handlers.runQuery(run);
    expect(r.ok).toBe(false);
    expect(s.store.rows[0]).toMatchObject({ rowCount: null });
  });
  it("never puts the password, tenant or rows in a failure", async () => {
    const s = setup({ respond: () => Promise.reject(new Error(`boom ${PASSWORD} https://tenant.example.com`)) });
    const r = await s.handlers.runQuery(run);
    expect(JSON.stringify(r)).not.toMatch(/S3cret|tenant\.example/);
  });
  it("keeps working when history fails", async () => {
    const r = await setup({ historyBroken: true }).handlers.runQuery(run);
    expect(r.ok).toBe(true);
  });
  it("can be cancelled by request id", async () => {
    const s = setup({
      respond: (r) =>
        new Promise<HttpResponse>((_res, rej) => {
          r.signal.addEventListener("abort", () => { rej(new Error("aborted")); });
        }),
    });
    const pending = s.handlers.runQuery(run);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect((await s.handlers.cancelQuery({ requestId: "r1" })).ok).toBe(true);
    expect(await pending).toMatchObject({ ok: false, error: { kind: "cancelled" } });
  });
  it("refuses a second query with the same request id while one runs, and allows it afterwards", async () => {
    let release: (() => void) | undefined;
    const s = setup({
      respond: () =>
        new Promise<HttpResponse>((resolve) => {
          release = () => { resolve({ status: 200, body: envelope(ROWS) }); };
        }),
    });
    const first = s.handlers.runQuery(run);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await s.handlers.runQuery(run)).toMatchObject({ ok: false, error: { kind: "duplicate_request" } });
    release?.();
    expect((await first).ok).toBe(true);
    const again = s.handlers.runQuery(run);
    await new Promise((resolve) => setTimeout(resolve, 10));
    release?.();
    expect((await again).ok).toBe(true);
  });
  it("cancelling an unknown request is harmless", async () => {
    expect((await setup().handlers.cancelQuery({ requestId: "nothing" })).ok).toBe(true);
  });
});

describe("diagnostic log of a query", () => {
  it("keeps the kind and the ORA code of a database error, never its text", async () => {
    const events: { event: string; fields: Record<string, unknown> }[] = [];
    const s = setup({ respond: () => Promise.resolve({ status: 500, body: faultWithValue }), diagnostics: (event, fields) => events.push({ event, fields: { ...fields } }) });
    await s.handlers.runQuery(run);
    expect(events.find((x) => x.event === "query.end")?.fields).toMatchObject({ ok: false, kind: "database", code: "ORA-01722" });
    expect(JSON.stringify(events)).not.toContain(ROW_VALUE);
  });
});
