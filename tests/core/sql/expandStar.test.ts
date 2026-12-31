import { describe, expect, it } from "vitest";
import { buildStarReplacement, planStarExpansion } from "../../../src/core/sql/expandStar";

const plan = (sql: string, at = 0, to = at) => planStarExpansion(sql, at, to);
const ok = (sql: string, at = 0, to = at) => {
  const r = plan(sql, at, to);
  if (!r.ok) throw new Error(r.message);
  return r.plan;
};
const cols = new Map([
  ["PER_ALL_PEOPLE_F", ["PERSON_ID", "PERSON_NUMBER"]],
  ["PER_PERSON_NAMES_F", ["PERSON_ID", "LAST_NAME"]],
]);

describe("planStarExpansion", () => {
  it("expands the only star of a one-table query without qualifying the columns", () => {
    const sql = "SELECT * FROM per_all_people_f";
    const p = ok(sql);
    expect(p.tables).toEqual([{ table: "PER_ALL_PEOPLE_F", qualifier: null }]);
    expect(sql.slice(p.start, p.end)).toBe("*");
    const r = buildStarReplacement(p, cols);
    expect(r).toEqual({ ok: true, text: "PERSON_ID, PERSON_NUMBER", count: 2 });
  });
  it("qualifies every column with the alias when there is more than one table", () => {
    const p = ok("SELECT * FROM per_all_people_f p JOIN per_person_names_f n ON n.person_id = p.person_id");
    expect(p.tables).toEqual([{ table: "PER_ALL_PEOPLE_F", qualifier: "p" }, { table: "PER_PERSON_NAMES_F", qualifier: "n" }]);
    expect(buildStarReplacement(p, cols)).toMatchObject({ text: "p.PERSON_ID, p.PERSON_NUMBER, n.PERSON_ID, n.LAST_NAME" });
  });
  it("expands only alias.* and keeps the rest of the select list", () => {
    const sql = "SELECT n.*, p.person_number FROM per_all_people_f p, per_person_names_f n";
    const p = ok(sql, sql.indexOf("n.*") + 2);
    expect(sql.slice(p.start, p.end)).toBe("n.*");
    expect(p.tables).toEqual([{ table: "PER_PERSON_NAMES_F", qualifier: "n" }]);
    expect(buildStarReplacement(p, cols)).toMatchObject({ text: "n.PERSON_ID, n.LAST_NAME" });
  });
  it("uses a schema-qualified table by its plain name", () => {
    expect(ok("select * from hcm.per_all_people_f").tables[0]?.table).toBe("PER_ALL_PEOPLE_F");
  });
  it("ignores count(*) and multiplication", () => {
    expect(plan("SELECT COUNT(*) FROM t").ok).toBe(false);
    expect(plan("SELECT a * b FROM t").ok).toBe(false);
  });
  it("picks the star under the cursor when there are several", () => {
    const sql = "SELECT * FROM (SELECT * FROM per_all_people_f) x";
    const second = sql.lastIndexOf("*");
    const p = ok(sql, second);
    expect(p.tables).toEqual([{ table: "PER_ALL_PEOPLE_F", qualifier: null }]);
    expect(sql.slice(p.start, p.end)).toBe("*");
    expect(p.start).toBe(second);
  });
  it("asks where to put the cursor when it is ambiguous", () => {
    const sql = "SELECT * FROM a UNION SELECT * FROM b";
    expect(plan(sql, 7, 7).ok).toBe(true);
    expect(plan(sql, 0, 0).ok).toBe(false);
  });
  it("refuses a star over a subquery in FROM, because its columns are unknown", () => {
    const r = plan("SELECT * FROM (SELECT 1 AS a FROM dual) x");
    expect(!r.ok && r.message).toMatch(/subquery/);
  });
  it("refuses an alias that the query does not have", () => {
    const r = plan("SELECT z.* FROM per_all_people_f p");
    expect(!r.ok && r.message).toMatch(/z is not a table or alias/);
  });
  it("refuses a select list without FROM", () => {
    expect(plan("SELECT *").ok).toBe(false);
  });
  it("is not fooled by a star or FROM inside strings and comments", () => {
    const sql = "SELECT * /* FROM nothing */ FROM t -- WHERE x = '*'";
    expect(ok(sql).tables[0]?.table).toBe("T");
    expect(plan("SELECT 'a * b' FROM t").ok).toBe(false);
  });
  it("stops the FROM list at WHERE, ORDER BY and joins' ON conditions", () => {
    const p = ok("SELECT * FROM a x LEFT JOIN b y ON y.id = x.id WHERE x.id > 1 ORDER BY 1");
    expect(p.tables.map((t) => t.table)).toEqual(["A", "B"]);
  });
  it("refuses text with an unfinished string", () => {
    expect(plan("SELECT * FROM t WHERE a = 'x").ok).toBe(false);
  });
  it("accepts a selection that covers the star", () => {
    const sql = "SELECT * FROM t";
    expect(plan(sql, 7, 8).ok).toBe(true);
  });
});

describe("buildStarReplacement", () => {
  it("says which table has no known columns", () => {
    const p = ok("SELECT * FROM mystery");
    const r = buildStarReplacement(p, new Map());
    expect(!r.ok && r.message).toMatch(/MYSTERY/);
  });
});
