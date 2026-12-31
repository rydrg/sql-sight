import { describe, expect, it } from "vitest";
import { applyBinds, extractBindNames, MAX_TEXT_BIND_CHARS } from "../../../src/core/binds/binds";
import { validateSelectOnly } from "../../../src/core/sql/validator";

const run = (sql: string, values: Parameters<typeof applyBinds>[1]): string => {
  const r = applyBinds(sql, values);
  if (!r.ok) throw new Error(r.problems.map((p) => p.message).join("; "));
  return r.sql;
};

describe("extractBindNames", () => {
  it("lists names once, in order, ignoring case", () => {
    expect(extractBindNames("select 1 from t where a = :Id or b = :ID or c = :name")).toEqual(["Id", "name"]);
  });
  it("ignores colons in strings, comments and :=", () => {
    expect(extractBindNames("select ':x' from t -- :y\n/* :z */ where a := 1")).toEqual([]);
  });
  it("supports positional binds", () => {
    expect(extractBindNames("select 1 from t where a = :1 and b = :2")).toEqual(["1", "2"]);
  });
});

describe("applyBinds", () => {
  it("quotes text and doubles single quotes", () => {
    expect(run("select 1 from t where n = :n", { n: { type: "text", value: "O'Brien" } })).toBe(
      "select 1 from t where n = 'O''Brien'",
    );
  });
  it("keeps an injection attempt inside the literal", () => {
    const sql = run("select 1 from t where n = :n", { n: { type: "text", value: "x' or '1'='1" } });
    expect(sql).toBe("select 1 from t where n = 'x'' or ''1''=''1'");
    expect(validateSelectOnly(sql).ok).toBe(true);
  });
  it("a text value holding a semicolon or write keyword stays a string", () => {
    const sql = run("select 1 from t where n = :n", { n: { type: "text", value: "x'; drop table t; --" } });
    expect(validateSelectOnly(sql).ok).toBe(true);
  });
  it("replaces every use of the same name", () => {
    expect(run("select :a, :A from t", { a: { type: "number", value: "5" } })).toBe("select 5, 5 from t");
  });
  it("does not touch text inside strings or comments", () => {
    expect(run("select ':a' from t /* :a */ where x = :a", { a: { type: "number", value: "1" } })).toBe(
      "select ':a' from t /* :a */ where x = 1",
    );
  });
  it("does not re-scan a substituted value", () => {
    expect(run("select :a, :b from t", { a: { type: "text", value: ":b" }, b: { type: "number", value: "2" } })).toBe(
      "select ':b', 2 from t",
    );
  });
  it("builds numbers, dates, timestamps and null", () => {
    expect(
      run("select :n, :d, :t, :z from t", {
        n: { type: "number", value: " -1.5e3 " },
        d: { type: "date", value: "2024-02-29" },
        t: { type: "timestamp", value: "2024-02-29T23:59:58.123" },
        z: { type: "null" },
      }),
    ).toBe("select -1.5e3, DATE '2024-02-29', TIMESTAMP '2024-02-29 23:59:58.123', NULL from t");
  });
  it("reports every missing value", () => {
    const r = applyBinds("select :a, :b from t", { a: { type: "null" } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.map((p) => [p.code, p.name])).toEqual([["missing", "b"]]);
  });
  it.each([
    ["1; drop table t", "invalid_number"],
    ["1 or 1=1", "invalid_number"],
    ["", "invalid_number"],
    ["0x10", "invalid_number"],
    ["NaN", "invalid_number"],
  ])("rejects number %j", (value, code) => {
    const r = applyBinds("select :a from t", { a: { type: "number", value } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems[0]?.code).toBe(code);
  });
  it.each(["2023-02-29", "2024-13-01", "2024-00-10", "24-01-01", "2024-01-01'", "0000-01-01"])(
    "rejects date %j",
    (value) => {
      const r = applyBinds("select :a from t", { a: { type: "date", value } });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.problems[0]?.code).toBe("invalid_date");
    },
  );
  it.each(["2024-01-01 24:00:00", "2024-01-01 10:60:00", "2024-01-01", "2024-01-01 10:00:00'"])(
    "rejects timestamp %j",
    (value) => {
      const r = applyBinds("select :a from t", { a: { type: "timestamp", value } });
      expect(r.ok).toBe(false);
    },
  );
  it("rejects control characters and over-long text", () => {
    expect(applyBinds("select :a from t", { a: { type: "text", value: "a\u0000b" } }).ok).toBe(false);
    expect(applyBinds("select :a from t", { a: { type: "text", value: "a\u2028b" } }).ok).toBe(false);
    expect(applyBinds("select :a from t", { a: { type: "text", value: "x".repeat(MAX_TEXT_BIND_CHARS + 1) } }).ok).toBe(
      false,
    );
  });
  it("ignores extra values and leaves SQL without binds unchanged", () => {
    expect(run("select 1 from dual", { unused: { type: "null" } })).toBe("select 1 from dual");
  });
});
