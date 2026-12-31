import { describe, expect, it } from "vitest";
import { completionContext, referencedTables } from "../../../src/core/sql/completionContext";

/** The cursor is written as "|" in the text. */
function at(sample: string) {
  const offset = sample.indexOf("|");
  return completionContext(sample.replace("|", ""), offset);
}

describe("completionContext: tables", () => {
  it.each([
    ["select * from per_|", "PER_"],
    ["select * from |", ""],
    ["select * from a join pe|", "PE"],
    ["select * from a left outer join |", ""],
    ["select * from a, per|", "PER"],
    ["select * from a, b, |", ""],
    ["select * from (select x from pay|", "PAY"],
    ["SELECT * FROM\n  per_|", "PER_"],
  ])("suggests tables in %j", (sample, prefix) => {
    expect(at(sample)).toEqual({ kind: "table", prefix });
  });

  it("does not suggest after a table name, where an alias goes", () => {
    expect(at("select * from per_all_people_f |")).toBeNull();
    expect(at("select * from per_all_people_f p|")).toBeNull();
  });
  it("does not treat a comma in a select list as a table slot", () => {
    expect(at("select a, |")).toEqual({ kind: "column", prefix: "", qualifier: null });
    expect(at("select a, b|")).toEqual({ kind: "column", prefix: "B", qualifier: null });
  });
  it("goes back to column suggestions once the FROM list is over", () => {
    expect(at("select * from a where |")).toEqual({ kind: "column", prefix: "", qualifier: null });
    expect(at("select * from a join b on |")).toEqual({ kind: "column", prefix: "", qualifier: null });
    expect(at("select * from a group by x, |")).toEqual({ kind: "column", prefix: "", qualifier: null });
  });
});

describe("completionContext: columns after a dot", () => {
  it("names the qualifier in upper case", () => {
    expect(at("select p.| from per_all_people_f p")).toEqual({ kind: "column", prefix: "", qualifier: "P" });
    expect(at("select p.per| from per_all_people_f p")).toEqual({ kind: "column", prefix: "PER", qualifier: "P" });
    expect(at("select * from a where per_all_people_f.pers|")).toEqual({ kind: "column", prefix: "PERS", qualifier: "PER_ALL_PEOPLE_F" });
  });
  it("gives nothing after a dot with no name before it", () => {
    expect(at("select 1.|")).toBeNull();
    expect(at("select (a).|")).toBeNull();
  });
});

describe("completionContext: where nothing is suggested", () => {
  it.each([
    "select 'abc|",
    "select a -- note|",
    "select /* c| */ 1",
    "select a from t where x = '|'",
    "select 1 /* unfinished |",
    "select \"Quoted|\" from t",
    "select 12|",
    "select :bind|",
  ])("returns null for %j", (sample) => {
    expect(at(sample)).toBeNull();
  });
  it("returns null for an offset outside the text", () => {
    expect(completionContext("abc", 10)).toBeNull();
    expect(completionContext("abc", -1)).toBeNull();
  });
});

describe("referencedTables", () => {
  it("finds tables, aliases (with or without AS) and joins", () => {
    expect(referencedTables("select * from per_all_people_f p join per_person_names_f as n on p.person_id = n.person_id")).toEqual([
      { table: "PER_ALL_PEOPLE_F", alias: "P" },
      { table: "PER_PERSON_NAMES_F", alias: "N" },
    ]);
  });
  it("follows a comma list and drops the schema", () => {
    expect(referencedTables("select * from fusion.a x, b, c z where 1 = 1")).toEqual([
      { table: "A", alias: "X" },
      { table: "B", alias: null },
      { table: "C", alias: "Z" },
    ]);
  });
  it("does not take a keyword for an alias", () => {
    expect(referencedTables("select * from a where x = 1")).toEqual([{ table: "A", alias: null }]);
    expect(referencedTables("select * from a left join b on a.id = b.id")).toEqual([
      { table: "A", alias: null },
      { table: "B", alias: null },
    ]);
    expect(referencedTables("select * from a order by 1")).toEqual([{ table: "A", alias: null }]);
  });
  it("skips subqueries in FROM but still finds the tables inside them", () => {
    expect(referencedTables("select * from (select x from inner_t) q join outer_t o on 1 = 1")).toEqual([
      { table: "INNER_T", alias: null },
      { table: "OUTER_T", alias: "O" },
    ]);
  });
  it("copes with half-written SQL", () => {
    expect(referencedTables("select * from ")).toEqual([]);
    expect(referencedTables("select * from a join ")).toEqual([{ table: "A", alias: null }]);
    expect(referencedTables("")).toEqual([]);
  });
  it("ignores FROM inside strings and comments", () => {
    expect(referencedTables("select 'from x' from real_t -- from y")).toEqual([{ table: "REAL_T", alias: null }]);
  });
});
