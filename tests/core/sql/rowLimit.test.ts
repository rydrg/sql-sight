import { describe, expect, it } from "vitest";
import { applyRowLimit } from "../../../src/core/sql/rowLimit";

describe("applyRowLimit", () => {
  it("appends FETCH FIRST cap+1 ROWS ONLY on a new line", () => {
    const r = applyRowLimit("select * from t", 100);
    expect(r).toEqual({ sql: "select * from t\nFETCH FIRST 101 ROWS ONLY", limited: true, fetchRows: 101 });
  });

  it("puts the clause on its own line so a trailing -- comment cannot swallow it", () => {
    const r = applyRowLimit("select * from t -- note", 5);
    expect(r.sql).toBe("select * from t -- note\nFETCH FIRST 6 ROWS ONLY");
    expect(r.sql.split("\n")[1]).toBe("FETCH FIRST 6 ROWS ONLY");
  });

  it("trims trailing whitespace before appending", () => {
    expect(applyRowLimit("select 1 from dual  \n\n", 1).sql).toBe("select 1 from dual\nFETCH FIRST 2 ROWS ONLY");
  });

  it("works after ORDER BY and for WITH queries", () => {
    expect(applyRowLimit("select * from t order by a", 3).sql.endsWith("\nFETCH FIRST 4 ROWS ONLY")).toBe(true);
    expect(applyRowLimit("with x as (select 1 a from dual) select a from x", 3).limited).toBe(true);
  });

  it("adds the limit after an OFFSET, which alone does not limit anything", () => {
    expect(applyRowLimit("select * from t order by a offset 10 rows", 100)).toEqual({ sql: "select * from t order by a offset 10 rows\nFETCH FIRST 101 ROWS ONLY", limited: true, fetchRows: 101 });
  });

  it("keeps a smaller FETCH and lowers a larger one", () => {
    const small = "select * from t fetch first 5 rows only";
    expect(applyRowLimit(small, 100)).toEqual({ sql: small, limited: true, fetchRows: 101 });
    expect(applyRowLimit("select * from t offset 0 rows fetch next 900000 rows only -- all", 100).sql).toBe("select * from t offset 0 rows fetch next 101 rows only -- all");
    expect(applyRowLimit("select * from t order by a fetch first 500 rows with ties", 100).sql).toBe("select * from t order by a fetch first 101 rows with ties");
    expect(applyRowLimit("select * from t fetch first row only", 100).sql).toBe("select * from t fetch first row only");
  });

  it("says when it cannot compare the FETCH with the limit, and sends it as written", () => {
    for (const clause of ["fetch first 50 percent rows only", "fetch first (10 * 1000) rows only", "fetch first 1e9 rows only"]) {
      expect(applyRowLimit(`select * from t ${clause}`, 100)).toEqual({ sql: `select * from t ${clause}`, limited: false, fetchRows: 101 });
    }
  });

  it("does not take a column named fetch or offset for a clause", () => {
    expect(applyRowLimit("select offset, fetch from t", 10).sql).toBe("select offset, fetch from t\nFETCH FIRST 11 ROWS ONLY");
  });

  it("is not fooled by FETCH inside a subquery, a string or a comment", () => {
    expect(applyRowLimit("select * from (select * from t fetch first 1 rows only)", 10).sql).toMatch(/\nFETCH FIRST 11 ROWS ONLY$/);
    expect(applyRowLimit("select 'fetch first' from dual", 10).sql).toMatch(/\nFETCH FIRST 11 ROWS ONLY$/);
    expect(applyRowLimit("select 1 from dual /* offset */", 10).sql).toMatch(/\nFETCH FIRST 11 ROWS ONLY$/);
  });

  it("rejects an invalid cap", () => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => applyRowLimit("select 1 from dual", bad)).toThrow(RangeError);
    }
  });
});
