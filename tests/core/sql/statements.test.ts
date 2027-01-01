import { describe, expect, it } from "vitest";
import { pickStatement, splitStatements } from "../../../src/core/sql/statements";
import { validateSelectOnly } from "../../../src/core/sql/validator";

const parts = (text: string): string[] => splitStatements(text).map((s) => text.slice(s.start, s.end));
/** The text with "|" at the cursor, or with "[" and "]" around the selection. */
const pick = (marked: string) => {
  const cursor = marked.indexOf("|");
  if (cursor >= 0) return pickStatement(marked.replace("|", ""), { start: cursor, end: cursor });
  const start = marked.indexOf("[");
  return pickStatement(marked.replace("[", "").replace("]", ""), { start, end: marked.indexOf("]") - 1 });
};

describe("splitStatements", () => {
  it("ends a statement at a semicolon, and leaves the semicolon out", () => {
    expect(parts("select 1 from a;\nselect 2 from b ;\n\n;; ")).toEqual(["select 1 from a", "select 2 from b"]);
    expect(parts("select 1 from a;")).toEqual(["select 1 from a"]);
    expect(parts("  \n ")).toEqual([]);
    expect(parts("-- only a note\n;")).toEqual([]);
  });
  it("ends a statement where a new query starts", () => {
    expect(parts("select 1 from a\nselect 2 from b\n\nwith x as (select 3 from c) select * from x\nWITH y (n) AS (select 4 from d) select n from y")).toEqual([
      "select 1 from a", "select 2 from b", "with x as (select 3 from c) select * from x", "WITH y (n) AS (select 4 from d) select n from y",
    ]);
  });
  it.each([
    "select 1 from a union select 2 from b",
    "select 1 from a\nUNION ALL\n\nselect 2 from b\nminus\nselect 3 from c intersect select 4 from d except select 5 from e",
    "select 1 from a union -- note\nselect 2 from b",
    "select (select max(x) from b) m from a where x in (select y from c)\n\norder by 1",
    "with x as (select 1 n from a), y as (select 2 n from b)\n\nselect * from x, y",
    "select * from a start with b is null connect by prior c = d",
    "select * from a start with nvl(b, 0) = 0 connect by prior c = d",
    "select * from a order by 1 fetch first 5 rows with ties",
    "select cast(a as timestamp with time zone) from b",
    "select 'x; select 1 from a' a, q'[;]' b, \"select;\" from t /* ; select */ where 1 = 1",
    "select case when a = 1 then 'select' end from t",
  ])("keeps one query together: %s", (sql) => {
    expect(parts(sql)).toEqual([sql]);
  });
  it("gives a comment on its own line to the statement below it, and one at the end of a line to that line", () => {
    expect(parts("-- first\nselect 1 from a; -- about the first\n-- second\n/* more */\nselect 2 from b\n-- third\nselect 3 from c -- end")).toEqual([
      "-- first\nselect 1 from a", "-- second\n/* more */\nselect 2 from b", "-- third\nselect 3 from c",
    ]);
  });
  it("does not split text that it cannot read, so that the validator sees the problem", () => {
    expect(parts("select 1 from a;\nselect 'open from b;\nselect 2 from c")).toEqual(["select 1 from a", "select 'open from b;\nselect 2 from c"]);
    expect(parts("select (1 from a\nselect 2 from b")).toHaveLength(1);
    expect(parts("select 1) from a\nselect 2 from b")).toEqual(["select 1) from a", "select 2 from b"]);
  });
  it("never hides a write: what comes with it is refused", () => {
    for (const text of ["delete from a\nselect 1 from b", "insert into a\nselect 1 from b", "update a set b = 1"]) {
      const all = parts(text);
      expect(all).toHaveLength(1);
      expect(validateSelectOnly(all[0] ?? "").ok).toBe(false);
    }
  });
});

describe("pickStatement", () => {
  it("runs the statement at the cursor, and says which one it is", () => {
    const text = (at: number) => ["select 1 from a;", "select 2", "  from b;", "", "select 3 from c"].map((line, i) => (i === at ? `${line.slice(0, 3)}|${line.slice(3)}` : line)).join("\n");
    expect(pick(text(0))).toEqual({ sql: "select 1 from a", label: "Statement 1 of 3" });
    expect(pick(text(1))).toEqual({ sql: "select 2\n  from b", label: "Statement 2 of 3" });
    expect(pick(text(2))).toEqual({ sql: "select 2\n  from b", label: "Statement 2 of 3" });
    expect(pick(text(4))).toEqual({ sql: "select 3 from c", label: "Statement 3 of 3" });
  });
  it("takes the statement above when the cursor is between two, and the first when it is above all", () => {
    expect(pick("select 1 from a;|\nselect 2 from b").sql).toBe("select 1 from a");
    expect(pick("select 1 from a;\n|\nselect 2 from b").sql).toBe("select 1 from a");
    expect(pick("select 1 from a;\n|select 2 from b").sql).toBe("select 2 from b");
    expect(pick("|\n\nselect 1 from a;\nselect 2 from b").sql).toBe("select 1 from a");
    expect(pick("select 1 from a;\nselect 2 from b;\n\n|").sql).toBe("select 2 from b");
    expect(pick("select 1 from a;\n-- the sec|ond\nselect 2 from b").sql).toBe("-- the second\nselect 2 from b");
  });
  it("has no label for a tab with one statement, and takes its semicolon off", () => {
    expect(pick("select 1 from a;|")).toEqual({ sql: "select 1 from a", label: null });
    expect(pickStatement("select 1 from a", null)).toEqual({ sql: "select 1 from a", label: null });
  });
  it("runs exactly the selected text, also a part of a statement", () => {
    expect(pick("select * from a where x in ([select y from b]);\nselect 2 from c")).toEqual({ sql: "select y from b", label: "Selected text" });
    expect(pick("select 1 from a;\n[select 2 from b;\n]select 3 from c")).toEqual({ sql: "select 2 from b", label: "Selected text" });
    expect(pick("select [full_name] from a")).toEqual({ sql: "full_name", label: "Selected text" });
  });
  it("runs only the first of several selected statements", () => {
    expect(pick("select 1 from a;\n[select 2 from b;\nselect 3 from c]")).toEqual({ sql: "select 2 from b", label: "Statement 1 of 2 in the selection" });
  });
  it("takes a selection of only spaces as a cursor", () => {
    expect(pick("select 1 from a;\nselect 2[ ]from b").sql).toBe("select 2 from b");
  });
  it("leaves text with no statement to the validator", () => {
    expect(validateSelectOnly(pick("-- note|").sql)).toMatchObject({ ok: false, code: "empty" });
    expect(pick("[-- note]\nselect 1 from a")).toEqual({ sql: "-- note", label: "Selected text" });
  });
  it("never sends a semicolon that ends a statement", () => {
    for (const text of ["select 1 from a;;|", ";select 1 from a;|", "|select 1 from a; delete from b;", "[select 1 from a; drop table b;]"]) expect(validateSelectOnly(pick(text).sql).ok).toBe(true);
    expect(validateSelectOnly(pick("select 1 from a; dele|te from b;").sql).ok).toBe(false);
  });
});
