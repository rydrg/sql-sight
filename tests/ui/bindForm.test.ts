import { describe, expect, it } from "vitest";
import { checkBinds, syncFields, toBindValue } from "../../src/ui/logic/bindForm";

describe("syncFields", () => {
  it("lists the binds in the SQL in order, starting as empty text", () => {
    expect(syncFields("select 1 from dual where a = :first and b = :second", {})).toEqual({
      first: { kind: "text", text: "" },
      second: { kind: "text", text: "" },
    });
  });
  it("keeps earlier values for binds that are still there, ignoring case, and drops the rest", () => {
    const fields = syncFields("select :Keep from dual", { KEEP: { kind: "number", text: "5" }, gone: { kind: "text", text: "x" } });
    expect(fields).toEqual({ Keep: { kind: "number", text: "5" } });
  });
  it("ignores colons inside strings and comments", () => {
    expect(syncFields("select ':not_a_bind' from dual -- :nor_this", {})).toEqual({});
  });
});

describe("toBindValue", () => {
  it("builds typed values, and NULL has no value", () => {
    expect(toBindValue({ kind: "date", text: "2026-12-15" })).toEqual({ type: "date", value: "2026-12-15" });
    expect(toBindValue({ kind: "null", text: "ignored" })).toEqual({ type: "null" });
  });
});

describe("checkBinds", () => {
  const sql = "select 1 from dual where a = :n and d = :d";
  it("accepts good values", () => {
    const r = checkBinds(sql, { n: { kind: "number", text: "100001" }, d: { kind: "date", text: "2026-12-15" } });
    expect(r.ok).toBe(true);
  });
  it("reports each problem against its bind name", () => {
    const r = checkBinds(sql, { n: { kind: "number", text: "12abc" }, d: { kind: "date", text: "2026-02-30" } });
    expect(r.ok).toBe(false);
    expect(!r.ok && Object.keys(r.errors).sort()).toEqual(["d", "n"]);
  });
  it("treats a quote in text as data, never as SQL", () => {
    const r = checkBinds("select :t from dual", { t: { kind: "text", text: "x' or '1'='1" } });
    expect(r.ok).toBe(true);
  });
  it("refuses a bind that has no field", () => {
    const r = checkBinds(sql, { n: { kind: "number", text: "1" } });
    expect(r.ok).toBe(false);
  });
});
