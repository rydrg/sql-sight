import { describe, expect, it } from "vitest";
import { MAX_SQL_BYTES, validateSelectOnly } from "../../../src/core/sql/validator";
import type { ValidationCode } from "../../../src/core/sql/validator";

function codeOf(sql: string): ValidationCode | "ok" {
  const r = validateSelectOnly(sql);
  return r.ok ? "ok" : r.code;
}

describe("accepts", () => {
  it.each([
    ["plain select", "select * from per_all_people_f"],
    ["lowercase and mixed case", "SeLeCt person_number From per_all_people_f"],
    ["leading whitespace and newlines", "\n\n  select 1 from dual"],
    ["a leading comment", "-- note\nselect 1 from dual"],
    ["a leading block comment", "/* note */ select 1 from dual"],
    ["an optimizer hint", "select /*+ index(t idx) */ a from t"],
    ["a CTE", "with x as (select 1 a from dual) select a from x"],
    ["several CTEs", "with a as (select 1 n from dual), b as (select 2 n from dual) select * from a, b"],
    ["a parenthesised query", "(select 1 from dual)"],
    ["a subquery", "select * from (select 1 a from dual)"],
    ["union", "select 1 from dual union all select 2 from dual"],
    ["bind variables", "select * from t where a = :person_number and b = :1"],
    ["an Oracle outer join (+)", "select * from a, b where a.id = b.id(+)"],
    ["a column that contains a keyword", "select last_update_date, created_by from t"],
    ["a quoted identifier named like a keyword", 'select "BEGIN", "UPDATE" from t'],
    ["keywords inside a string", "select 'delete from x; drop table y' from dual"],
    ["keywords inside a line comment", "select 1 from dual -- delete from x"],
    ["keywords inside a block comment", "select 1 /* insert into x */ from dual"],
    ["a q-quoted string with a semicolon", "select q'[a;b]' from dual"],
    ["a trailing comment", "select 1 from dual -- done"],
    ["division on one line", "select a / b from t"],
    ["FETCH FIRST", "select * from t fetch first 5 rows only"],
    ["a minus-minus inside a string", "select '--' from dual"],
  ])("%s", (_name, sql) => {
    expect(codeOf(sql)).toBe("ok");
  });
});

describe("rejects the semicolon with a clear message", () => {
  it("rejects a trailing semicolon and asks to remove it", () => {
    const r = validateSelectOnly("select 1 from dual;");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("semicolon");
      expect(r.message).toMatch(/Remove the semicolon/);
      expect(r.position).toBe(18);
    }
  });

  it("rejects stacked statements", () => {
    expect(codeOf("select 1 from dual; select 2 from dual")).toBe("semicolon");
  });

  it("rejects a semicolon followed only by a comment", () => {
    expect(codeOf("select 1 from dual; -- done")).toBe("semicolon");
  });

  it("rejects a slash terminator on its own line", () => {
    expect(codeOf("select 1 from dual\n/\nselect 2 from dual")).toBe("slash_terminator");
    expect(codeOf("select 1 from dual\n  /  \n")).toBe("slash_terminator");
  });
});

describe("rejects writes, DDL and PL/SQL", () => {
  it.each([
    ["insert", "insert into t values (1)"],
    ["update", "update t set a = 1"],
    ["delete", "delete from t"],
    ["merge", "merge into t using s on (t.id = s.id) when matched then update set a = 1"],
    ["drop", "drop table t"],
    ["create", "create table t (a number)"],
    ["alter", "alter session set nls_date_format = 'YYYY'"],
    ["truncate", "truncate table t"],
    ["grant", "grant select on t to u"],
    ["commit", "commit"],
    ["call", "call my_proc()"],
    ["execute", "execute immediate 'x'"],
    ["anonymous block", "begin null; end"],
    ["declare block", "declare x number; begin null; end"],
    ["lock table", "lock table t in exclusive mode"],
  ])("%s", (_name, sql) => {
    expect(codeOf(sql)).not.toBe("ok");
  });

  it("rejects a write hidden after a CTE", () => {
    expect(codeOf("with x as (select 1 a from dual) insert into t select a from x")).toBe("forbidden_keyword");
  });

  it("rejects a write hidden inside a subquery", () => {
    expect(codeOf("select * from (select 1 from dual) where 1 = (delete from t)")).toBe("forbidden_keyword");
  });

  it("rejects SELECT ... FOR UPDATE", () => {
    expect(codeOf("select * from t for update")).toBe("forbidden_keyword");
  });

  it("rejects PL/SQL functions in a WITH clause", () => {
    expect(codeOf("with function f return number is begin return 1; end; select f from dual")).not.toBe("ok");
    expect(codeOf("with function f return number is x number := 1")).toBe("plsql");
    expect(codeOf("with procedure p is x number := 1")).toBe("plsql");
  });

  it("rejects a statement that does not start with SELECT or WITH", () => {
    expect(codeOf("show tables")).toBe("not_select");
    expect(codeOf("desc t")).toBe("not_select");
    expect(codeOf("1")).toBe("not_select");
    expect(codeOf("'select'")).toBe("not_select");
    expect(codeOf("(1)")).toBe("not_select");
  });

  it("rejects database links", () => {
    expect(codeOf("select * from t@remote")).toBe("database_link");
  });

  it("is case-insensitive for forbidden words", () => {
    expect(codeOf("select 1 from dual where 1 = 1 union DeLeTe")).toBe("forbidden_keyword");
  });
});

describe("fails safe (negative tests)", () => {
  it("rejects empty input, whitespace and comment-only input", () => {
    expect(codeOf("")).toBe("empty");
    expect(codeOf("   \n\t ")).toBe("empty");
    expect(codeOf("-- just a comment")).toBe("empty");
    expect(codeOf("/* nothing */")).toBe("empty");
  });

  it("rejects an unterminated string, comment or quoted name", () => {
    expect(codeOf("select 'abc from dual")).toBe("unterminated");
    expect(codeOf("select 1 /* abc from dual")).toBe("unterminated");
    expect(codeOf('select "abc from dual')).toBe("unterminated");
  });

  it("does not let an unterminated comment hide a write", () => {
    expect(codeOf("select 1 from dual /* ; delete from t")).toBe("unterminated");
  });

  it("rejects hidden and look-alike whitespace and control characters", () => {
    expect(codeOf("select\u00a01 from dual")).toBe("unsupported_character");
    expect(codeOf("select\u200b1 from dual")).toBe("unsupported_character");
    expect(codeOf("select\u202e1 from dual")).toBe("unsupported_character");
    expect(codeOf("select 1 from dual\u0000")).toBe("unsupported_character");
    expect(codeOf("select\u000b1")).not.toBe("unsupported_character"); // vertical tab is plain whitespace
  });

  it("allows non-ASCII text inside strings and comments", () => {
    expect(codeOf("select 'caf\u00e9 \u4e2d\u6587 \u200b' from dual -- \u202e")).toBe("ok");
  });

  it("rejects SQL that is too long", () => {
    const sql = `select '${"a".repeat(MAX_SQL_BYTES)}' from dual`;
    expect(codeOf(sql)).toBe("too_long");
  });

  it("counts bytes, not characters, for the length limit", () => {
    const sql = `select '${"\u4e2d".repeat(Math.ceil(MAX_SQL_BYTES / 3))}' from dual`;
    expect(codeOf(sql)).toBe("too_long");
  });

  it("accepts SQL just under the limit", () => {
    const pad = "a".repeat(MAX_SQL_BYTES - "select '' from dual".length);
    expect(codeOf(`select '${pad}' from dual`)).toBe("ok");
  });

  it("never throws on arbitrary input", () => {
    const samples = ["", "'", '"', "/*", "q'", "\\", "(((", ")))", ";;;", "@", "/", "\u0000", "\u{1F600}", "select", "with", "WITH ("];
    for (const s of samples) expect(() => validateSelectOnly(s)).not.toThrow();
  });

  it("returns a message and a code on every failure", () => {
    for (const s of ["", "drop table t", "select 1;", "select '", "select\u00a01"]) {
      const r = validateSelectOnly(s);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.message.length).toBeGreaterThan(5);
        expect(r.code.length).toBeGreaterThan(0);
      }
    }
  });
});
