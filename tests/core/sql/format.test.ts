import { describe, expect, it } from "vitest";
import { DEFAULT_FORMAT_STYLE, formatSql, MAX_FORMAT_CHARS, sameTokens } from "../../../src/core/sql/format";
import type { FormatStyle } from "../../../src/core/sql/format";
import { validateSelectOnly } from "../../../src/core/sql/validator";

/** Synthetic queries covering what Oracle SQL throws at a formatter. */
const CORPUS: readonly string[] = [
  "select a,b from t where x=:n and y in (1,2)",
  "select /*+ index(t i) */ a from t -- why\nwhere b=1",
  "with c as (select 1 x from dual) select * from c",
  "select q'[it's]' from dual",
  "select q'{a}'' }' , nq'!x!' from dual",
  "select 'a' || b, 1.5e3, \"Mixed Case\" from t order by 1 fetch first 5 rows only",
  "select a from t where x <> 1 and y != 2 and z >= 3 and w <= 4 and v ^= 5 and u ~= 6",
  "select * from a left outer join b on a.id=b.id(+)",
  "select a from t -- trailing comment",
  "select :1, :name from dual",
  "select case when a=1 then 'x' else 'y' end from t",
  "select listagg(a, ',') within group (order by a) from t",
  "select a from t where d > date '2026-01-01' and e = timestamp '2026-01-01 10:00:00'",
  "select a from t where x like 'a%' escape '\\'",
  "select a from t where x = 1;",
  "select a from t where x in (select y from u where z = 1) union all select b from v",
  "select sum(a) over (partition by b order by c rows between unbounded preceding and current row) from t",
  "select a /* inline */ , b from t /* end */",
  "select a from t where x = 'it''s' and y = 'two  spaces   inside'",
  "select a,\n\n\n b\r\nfrom t",
  "select a from t\n-- first\n-- second\nwhere a=1",
  "select ename e, sal*12 yearly from emp where sal>1000 order by 2 desc nulls last",
  "select * from t as of timestamp (systimestamp - interval '1' hour)",
  "select a from t where regexp_like(b, '^[a-z]+$', 'i')",
  "select a from t connect by prior id = parent_id start with parent_id is null",
  "select 1 from dual where 1 = 1 and 2 = 2 or 3 = 3",
  "select a,b,c,d,e,f,g,h,i,j,k,l,m,n,o,p from some_long_table_name_one s1 join some_long_table_name_two s2 on s1.id=s2.id",
];

describe("formatSql", () => {
  it.each(CORPUS)("keeps every token of %j", (sql) => {
    const r = formatSql(sql);
    expect(r.ok).toBe(true);
    if (r.ok) expect(sameTokens(sql, r.text)).toBe(true);
  });

  it.each(CORPUS)("gives the same SELECT-only verdict before and after for %j", (sql) => {
    const r = formatSql(sql);
    if (!r.ok) throw new Error("expected to format");
    expect(validateSelectOnly(r.text).ok).toBe(validateSelectOnly(sql).ok);
  });

  it.each(CORPUS)("is stable: formatting twice changes nothing more for %j", (sql) => {
    const once = formatSql(sql);
    if (!once.ok) throw new Error("expected to format");
    const twice = formatSql(once.text);
    expect(twice.ok && twice.text).toBe(once.text);
  });

  it("lays a query out on separate lines", () => {
    const r = formatSql("select a,b from t where x=:n and y in (1,2)");
    expect(r.ok && r.text).toBe("select\n  a,\n  b\nfrom\n  t\nwhere\n  x = :n\n  and y in (1, 2)");
  });

  it("never rewrites the inside of a string", () => {
    const r = formatSql("select 'two  spaces   inside',   'it''s' from dual");
    expect(r.ok && r.text).toContain("'two  spaces   inside'");
    expect(r.ok && r.text).toContain("'it''s'");
  });

  it("keeps the case of keywords and names as typed", () => {
    const r = formatSql("SELECT Name, \"Mixed\" FROM Emp");
    expect(r.ok && r.text).toContain("SELECT");
    expect(r.ok && r.text).toContain("Name");
    expect(r.ok && r.text).toContain("FROM");
    expect(r.ok && r.text).toContain("\"Mixed\"");
  });

  it("keeps a line comment from swallowing the code after it", () => {
    const r = formatSql("select a -- note\n, b from t");
    expect(r.ok).toBe(true);
    if (r.ok) {
      const lines = r.text.split("\n");
      expect(lines.some((l) => l.includes("-- note") && l.includes("b"))).toBe(false);
    }
  });

  it("keeps the person's line ending style", () => {
    const r = formatSql("select a,\r\nb from t");
    expect(r.ok && r.text.includes("\r\n")).toBe(true);
    expect(r.ok && /[^\r]\n/.test(r.text)).toBe(false);
  });

  it("reports an already formatted query as unchanged", () => {
    const first = formatSql("select a,b from t");
    if (!first.ok) throw new Error("expected to format");
    const again = formatSql(first.text);
    expect(again.ok && again.unchanged).toBe(true);
  });

  it("leaves empty text alone", () => {
    expect(formatSql("")).toEqual({ ok: true, text: "", unchanged: true });
    expect(formatSql("  \n ")).toEqual({ ok: true, text: "  \n ", unchanged: true });
  });

  it("does not format text with an unfinished string, comment or unknown character", () => {
    for (const bad of ["select 'abc from t", "select a /* never closed from t", "select a from t where x = q'[abc", "select a ¤ from t"]) {
      const r = formatSql(bad);
      expect(r.ok).toBe(false);
    }
  });

  it("refuses text that is too long, without trying", () => {
    const r = formatSql(`select ${"a,".repeat(MAX_FORMAT_CHARS)} b from t`);
    expect(!r.ok && r.message).toContain("too long");
  });

  it("does not turn a rejected query into an accepted one, or the other way round", () => {
    for (const sql of ["delete from t", "select a from t; delete from t", "select a from t where x = 1; ", "update t set a = 1"]) {
      const r = formatSql(sql);
      if (r.ok) expect(validateSelectOnly(r.text).ok).toBe(validateSelectOnly(sql).ok);
    }
  });
});

describe("sameTokens (the safety check)", () => {
  it("ignores spacing and line breaks between tokens", () => {
    expect(sameTokens("select a,b from t", "select\n  a,\n  b\nfrom\n  t")).toBe(true);
  });
  it("ignores spacing inside comments only", () => {
    expect(sameTokens("select /* a   b */ 1 from dual", "select /* a b */ 1 from dual")).toBe(true);
    expect(sameTokens("select /*+ index(t  i) */ 1 from t", "select /*+ index(t i) */ 1 from t")).toBe(true);
  });
  it.each([
    ["a changed word", "select a from t", "select b from t"],
    ["a changed number", "select 1 from t", "select 2 from t"],
    ["a changed string", "select 'a' from t", "select 'b' from t"],
    ["spacing inside a string", "select 'a  b' from t", "select 'a b' from t"],
    ["a dropped token", "select a from t where x = 1", "select a from t where x"],
    ["an added token", "select a from t", "select a from t where 1 = 1"],
    ["a changed operator", "select a from t where x < 1", "select a from t where x > 1"],
    ["changed case", "select a from t", "SELECT a from t"],
    ["a changed comment", "select a from t -- one", "select a from t -- two"],
    ["code pulled into a line comment", "select a -- c\n, b from t", "select a -- c , b from t"],
    ["a changed bind name", "select :a from dual", "select :b from dual"],
  ])("detects %s", (_name, before, after) => {
    expect(sameTokens(before, after)).toBe(false);
  });
});

describe("format style options", () => {
  const sql = "select a, b, c from t where x = 1 and y = 2 or z = 3";
  const run = (style: Partial<FormatStyle>) => {
    const r = formatSql(sql, { style: { ...DEFAULT_FORMAT_STYLE, ...style } });
    if (!r.ok) throw new Error(r.message);
    return r.text;
  };
  it("changes keyword case but never the names or values", () => {
    expect(run({ keywordCase: "upper" })).toContain("SELECT");
    expect(run({ keywordCase: "lower" })).not.toMatch(/SELECT/);
    expect(formatSql("select Mixed_Case, 'Str' from t", { style: { ...DEFAULT_FORMAT_STYLE, keywordCase: "upper" } })).toMatchObject({ ok: true });
    const r = formatSql("select Mixed_Case, 'Str' from t", { style: { ...DEFAULT_FORMAT_STYLE, keywordCase: "upper" } });
    expect(r.ok && r.text).toContain("Mixed_Case");
    expect(r.ok && r.text).toContain("'Str'");
  });
  it("puts the comma at the start of the next line when asked", () => {
    const first = run({ commaPosition: "start" });
    expect(first).toMatch(/\n\s+, b/);
    expect(first).not.toMatch(/,\n/);
    expect(run({ commaPosition: "end" })).toMatch(/a,\n/);
  });
  it("leaves a comma next to a comment where it is", () => {
    const r = formatSql("select a, -- first\n b from t", { style: { ...DEFAULT_FORMAT_STYLE, commaPosition: "start" } });
    expect(r.ok).toBe(true);
    expect(r.ok && r.text).toContain("-- first");
  });
  it("moves AND and OR, aligns keywords, packs operators and uses tabs", () => {
    expect(run({ logicalOperator: "after" })).toMatch(/and\n/i);
    expect(run({ logicalOperator: "before" })).toMatch(/\n\s+and/i);
    expect(run({ indentStyle: "tabularLeft" })).not.toBe(run({ indentStyle: "standard" }));
    expect(run({ denseOperators: true })).toContain("x=1");
    expect(run({ useTabs: true })).toContain("\t");
  });
  it("still refuses a result that changed the query", () => {
    expect(sameTokens("select a from t", "select b from t", true)).toBe(false);
    expect(sameTokens("select a from t", "SELECT A FROM T", true)).toBe(true);
    expect(sameTokens("select a from t", "SELECT A FROM T", false)).toBe(false);
  });
});
