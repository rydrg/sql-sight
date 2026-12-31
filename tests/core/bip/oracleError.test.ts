import { describe, expect, it } from "vitest";
import { oracleCodes, shareableError } from "../../../src/core/bip/oracleError";

const VALUE = "SYNTHETIC-ROW-VALUE";

describe("oracleCodes", () => {
  it("gives each code once, in order, without the line-number code", () => {
    expect(oracleCodes("ORA-12801: error\nORA-01722: invalid number\nORA-06512: at line 1\nORA-01722: again")).toEqual(["ORA-12801", "ORA-01722"]);
    expect(oracleCodes("no code here, ORA-1")).toEqual([]);
  });
});

describe("shareableError", () => {
  it.each([
    `ORA-01722: unable to convert string value containing ${VALUE} to a number: PERSON_NUMBER`,
    `ORA-01722: invalid number "${VALUE}"`,
    `ORA-20001: Person ${VALUE} is not valid`,
    `ORA-12801: error; ORA-01722: value '${VALUE}'`,
    `ORA-06512: at "${VALUE}", line 1`,
  ])("drops a value from a row: %s", (error) => {
    const text = shareableError(error, "SELECT person_number FROM per_all_people_f");
    expect(text).not.toContain(VALUE);
    expect(text).not.toBe("");
  });
  it("keeps the code with its standard text", () => {
    expect(shareableError("ORA-01722: whatever", "")).toBe("ORA-01722: invalid number");
    expect(shareableError("ORA-12801: whatever", "")).toBe("ORA-12801");
  });
  it("keeps a quoted name only when the query or the columns already have it", () => {
    expect(shareableError('ORA-00904: "P"."PERS_ID": invalid identifier', "select p.pers_id from t p")).toBe("ORA-00904: invalid identifier\nNames in the error: P, PERS_ID");
    expect(shareableError('ORA-00904: "OTHER": invalid identifier', "select 1 from t")).toBe("ORA-00904: invalid identifier");
  });
  it("leaves the app's own messages as they are", () => {
    expect(shareableError("Remove the semicolon.", "")).toBe("Remove the semicolon.");
  });
});
