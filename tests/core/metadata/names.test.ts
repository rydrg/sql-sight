import { describe, expect, it } from "vitest";
import { COMMON_OBJECTS } from "../../../src/core/metadata/commonObjects";
import {
  APPLICATION_IDS,
  COLUMN_BATCH_SIZE,
  bulkColumnsQuery,
  DEFAULT_APPLICATIONS,
  hasPrefix,
  isUsableName,
  likePattern,
  parsePrefixes,
  PREFIX_SQL,
  formatDataType,
  rankSuggestions,
  usableColumns,
  usableNames,
  validateMetadataSettings,
} from "../../../src/core/metadata/names";

describe("usable names", () => {
  it.each(["PER_ALL_PEOPLE_F", "A", "X$1", "T#2", "PAY_V"])("accepts %s", (n) => {
    expect(isUsableName(n)).toBe(true);
  });
  it.each(["per_all_people_f", "Mixed", "1ABC", "_X", "A B", "A-B", "", "DR$POI_X", "AQ$_FOO", "MLOG$_T", "RUPD$_T", "DM$VWZCA_X", "ADXX_XLA_TAB_GT", `A${"B".repeat(128)}`])("refuses %j", (n) => {
    expect(isUsableName(n)).toBe(false);
  });
  it("refuses things that are not text", () => {
    for (const v of [null, undefined, 5, {}, ["A"]]) expect(isUsableName(v)).toBe(false);
  });
  it("sorts, de-duplicates and filters a list", () => {
    expect(usableNames(["B_T", "A_T", "B_T", "lower", "DR$X", 7, "C_T"])).toEqual(["A_T", "B_T", "C_T"]);
  });
  it("keeps column order and drops odd names", () => {
    expect(usableColumns(["PERSON_ID", "ATTRIBUTE1", "PERSON_ID", "odd name", 3])).toEqual(["PERSON_ID", "ATTRIBUTE1"]);
  });
});

describe("prefix query", () => {
  it("escapes _ and % so a prefix cannot match more than it names", () => {
    expect(likePattern("PER_")).toBe("PER\\_%");
    expect(likePattern("A%B_")).toBe("A\\%B\\_%");
    expect(likePattern("X")).toBe("X%");
  });
  it("uses the escape character the pattern is written for", () => {
    expect(PREFIX_SQL).toContain("LIKE :p ESCAPE '\\'");
    expect(PREFIX_SQL).toContain("object_name = UPPER(object_name)");
  });
  it("matches names by prefix", () => {
    expect(hasPrefix("PER_X", ["PAY_", "PER_"])).toBe(true);
    expect(hasPrefix("PERX", ["PER_"])).toBe(false);
    expect(hasPrefix("PER_X", [])).toBe(false);
  });
});

describe("default applications", () => {
  it("cover the four applications in order, with valid, non-repeating prefixes", () => {
    expect(DEFAULT_APPLICATIONS.map((a) => a.id)).toEqual([...APPLICATION_IDS]);
    expect(validateMetadataSettings({ applications: DEFAULT_APPLICATIONS }).ok).toBe(true);
    for (const a of DEFAULT_APPLICATIONS) expect(new Set(a.prefixes).size).toBe(a.prefixes.length);
  });
  it("do not claim the same prefix twice", () => {
    const all = DEFAULT_APPLICATIONS.flatMap((a) => a.prefixes);
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("parsePrefixes", () => {
  it("accepts commas, spaces and new lines, upper-cases, and removes repeats", () => {
    expect(parsePrefixes("per_, pay_\nben_ PER_")).toEqual({ ok: true, prefixes: ["PER_", "PAY_", "BEN_"] });
  });
  it("accepts an empty list", () => {
    expect(parsePrefixes("  ")).toEqual({ ok: true, prefixes: [] });
  });
  it.each(["1ABC", "a b!", "x'y", "PER_%", "A".repeat(32)])("refuses %j", (text) => {
    expect(parsePrefixes(text).ok).toBe(false);
  });
  it("refuses too many", () => {
    expect(parsePrefixes(Array.from({ length: 51 }, (_, i) => `P${String(i)}_`).join(" ")).ok).toBe(false);
  });
});

describe("validateMetadataSettings", () => {
  const good = (): { id: string; prefixes: string[] }[] => APPLICATION_IDS.map((id) => ({ id, prefixes: ["X_"] }));
  it("accepts one entry per application, in order, with empty lists allowed", () => {
    expect(validateMetadataSettings({ applications: good() }).ok).toBe(true);
    expect(validateMetadataSettings({ applications: APPLICATION_IDS.map((id) => ({ id, prefixes: [] })) }).ok).toBe(true);
  });
  it.each([
    ["null", null],
    ["a list", []],
    ["a string", "x"],
    ["no applications", {}],
    ["an extra field", { applications: good(), extra: 1 }],
    ["too few applications", { applications: good().slice(0, 3) }],
    ["too many applications", { applications: [...good(), { id: "hcm", prefixes: [] }] }],
    ["wrong order", { applications: [...good()].reverse() }],
    ["an unknown id", { applications: good().map((a, i) => (i === 0 ? { ...a, id: "other" } : a)) }],
    ["a lower-case prefix", { applications: good().map((a, i) => (i === 0 ? { ...a, prefixes: ["per_"] } : a)) }],
    ["a non-text prefix", { applications: good().map((a, i) => (i === 0 ? { ...a, prefixes: [1] } : a)) }],
    ["prefixes not a list", { applications: good().map((a, i) => (i === 0 ? { ...a, prefixes: "PER_" } : a)) }],
    ["an extra field in an entry", { applications: good().map((a, i) => (i === 0 ? { ...a, extra: 1 } : a)) }],
    ["too many prefixes", { applications: good().map((a, i) => (i === 0 ? { ...a, prefixes: Array.from({ length: 51 }, (_, n) => `P${String(n)}_`) } : a)) }],
  ])("refuses %s", (_name, value) => {
    expect(validateMetadataSettings(value).ok).toBe(false);
  });
});

describe("rankSuggestions", () => {
  const names = ["ACA_X", "PAY_ACTION", "PER_ALL_ASSIGNMENTS_M", "PER_ALL_PEOPLE_F", "PER_PERSON_NAMES_F", "ZCA_PER_THING"];
  it("puts names that start with the text before names that contain it", () => {
    expect(rankSuggestions("per_", names, [], 10)).toEqual(["PER_ALL_ASSIGNMENTS_M", "PER_ALL_PEOPLE_F", "PER_PERSON_NAMES_F", "ZCA_PER_THING"]);
  });
  it("ranks earlier prefix groups first inside each group", () => {
    expect(rankSuggestions("pe", ["PEAR_X", "PER_Y", "ZPE_Q"], [["PER_"]], 10)).toEqual(["PER_Y", "PEAR_X", "ZPE_Q"]);
    // The first application's names come before the second's, whatever the alphabet says.
    expect(rankSuggestions("a", ["AP_X", "AR_Y", "ATTR_Z"], [["ATTR_"], ["AR_"], ["AP_"]], 10)).toEqual(["ATTR_Z", "AR_Y", "AP_X"]);
  });
  it("puts names that match no group after the ones that do", () => {
    expect(rankSuggestions("a", ["AA_X", "AB_Y"], [["AB_"]], 10)).toEqual(["AB_Y", "AA_X"]);
  });
  it("ignores case, honours the limit and returns nothing for empty text", () => {
    expect(rankSuggestions("per_all", names, [], 1)).toEqual(["PER_ALL_ASSIGNMENTS_M"]);
    expect(rankSuggestions("", names, [], 5)).toEqual([]);
    expect(rankSuggestions("per", names, [], 0)).toEqual([]);
  });
  it("only matches inside a name from two characters on", () => {
    expect(rankSuggestions("E", ["PER_X"], [], 5)).toEqual([]);
    expect(rankSuggestions("ER", ["PER_X"], [], 5)).toEqual(["PER_X"]);
  });
});

describe("formatDataType", () => {
  it("writes the usual type names", () => {
    expect(formatDataType("NUMBER", 22, 18, 0)).toBe("NUMBER(18)");
    expect(formatDataType("NUMBER", 22, "12", "2")).toBe("NUMBER(12,2)");
    expect(formatDataType("NUMBER", 22, "", "")).toBe("NUMBER");
    expect(formatDataType("varchar2", "30", "", "")).toBe("VARCHAR2(30)");
    expect(formatDataType("DATE", 7, "", "")).toBe("DATE");
    expect(formatDataType("TIMESTAMP(6)", 11, "", "")).toBe("TIMESTAMP(6)");
  });
  it("shows a dash for anything odd", () => {
    expect(formatDataType(null, 1, 1, 1)).toBe("-");
    expect(formatDataType("A<script>", 1, 1, 1)).toBe("-");
    expect(formatDataType("VARCHAR2", "-5", "", "")).toBe("VARCHAR2");
  });
});

describe("bulkColumnsQuery", () => {
  it("asks for the columns of several names with one typed bind each, never putting a name in the text", () => {
    const q = bulkColumnsQuery(["PER_A", "PER_B"]);
    expect(q.sql).toBe("SELECT table_name, column_name FROM all_tab_columns WHERE table_name IN (:n1, :n2) ORDER BY table_name, column_id");
    expect(q.binds).toEqual({ n1: { type: "text", value: "PER_A" }, n2: { type: "text", value: "PER_B" } });
    expect(q.sql).not.toContain("PER_");
  });
  it("keeps every batch within the size limit", () => {
    expect(COLUMN_BATCH_SIZE).toBeGreaterThan(0);
    expect(COLUMN_BATCH_SIZE).toBeLessThanOrEqual(200);
  });
});

describe("COMMON_OBJECTS", () => {
  it("holds only usable, upper-case, unique names", () => {
    expect(COMMON_OBJECTS.length).toBeGreaterThan(1000);
    expect(new Set(COMMON_OBJECTS).size).toBe(COMMON_OBJECTS.length);
    expect(COMMON_OBJECTS.every((n) => isUsableName(n))).toBe(true);
  });
});

describe("shipped common columns", () => {
  it("answers null for a table it does not have, and only plain column names for those it has", async () => {
    const { commonColumnsOf } = await import("../../../src/core/metadata/commonColumns");
    expect(commonColumnsOf("NOT_A_REAL_TABLE")).toBeNull();
    for (const table of COMMON_OBJECTS) {
      const columns = commonColumnsOf(table);
      if (columns !== null) expect(columns.every((c) => /^[A-Z][A-Z0-9_$#]{0,127}$/.test(c))).toBe(true);
    }
  });
});

describe("shipped common columns, content", () => {
  it("covers a large share of the common list", async () => {
    const { commonColumnCount } = await import("../../../src/core/metadata/commonColumns");
    expect(commonColumnCount()).toBeGreaterThan(1000);
  });
});
