import { describe, expect, it } from "vitest";
import { buildSuggestions } from "../../src/ui/logic/suggest";
import type { SuggestSource } from "../../src/ui/logic/suggest";

const COLUMNS: Record<string, string[]> = {
  PER_ALL_PEOPLE_F: ["PERSON_ID", "PERSON_NUMBER", "EFFECTIVE_START_DATE", "ATTRIBUTE1"],
  PER_PERSON_NAMES_F: ["PERSON_ID", "FIRST_NAME", "LAST_NAME"],
};

function source(over: Partial<SuggestSource> = {}, calls: string[] = []): SuggestSource {
  return {
    tables: ["ACA_X", "PAY_ACTION", "PER_ALL_PEOPLE_F", "PER_PERSON_NAMES_F"],
    prefixGroups: [["PER_"]],
    columnsOf: (table) => {
      calls.push(table);
      return Promise.resolve(COLUMNS[table] ?? []);
    },
    ...over,
  };
}

/** The cursor is written as "|". */
async function suggest(sample: string, s: SuggestSource = source()) {
  const offset = sample.indexOf("|");
  return (await buildSuggestions(sample.replace("|", ""), offset, s)).map((x) => `${x.kind}:${x.label}`);
}

describe("table suggestions", () => {
  it("rank by the typed text, with focus prefixes first", async () => {
    expect(await suggest("select * from per|")).toEqual(["table:PER_ALL_PEOPLE_F", "table:PER_PERSON_NAMES_F"]);
    expect(await suggest("select * from pe|", source({ prefixGroups: [] }))).toEqual(["table:PER_ALL_PEOPLE_F", "table:PER_PERSON_NAMES_F"]);
    expect(await suggest("select * from pe|", source({ tables: ["PAY_PE", "PE_Z", "PER_A"], prefixGroups: [["PAY_"]] }))).toEqual(["table:PER_A", "table:PE_Z", "table:PAY_PE"]);
  });
  it("offer the common tables when no names are loaded yet", async () => {
    const out = await suggest("select * from per_all_people|", source({ tables: [] }));
    expect(out).toContain("table:PER_ALL_PEOPLE_F");
    expect(out.every((x) => x.startsWith("table:"))).toBe(true);
  });
  it("offer nothing for a prefix no common table starts with, when no names are loaded", async () => {
    expect(await suggest("select * from zzq|", source({ tables: [] }))).toEqual([]);
  });
  it("offer nothing inside a string", async () => {
    expect(await suggest("select 'from per|'")).toEqual([]);
  });
});

describe("column suggestions", () => {
  it("after an alias, offer that table's columns that match", async () => {
    expect(await suggest("select p.pers| from per_all_people_f p")).toEqual(["column:PERSON_ID", "column:PERSON_NUMBER"]);
    expect(await suggest("select p.| from per_all_people_f p")).toHaveLength(4);
  });
  it("after a table name, offer that table's columns", async () => {
    expect(await suggest("select per_person_names_f.fir| from per_person_names_f")).toEqual(["column:FIRST_NAME"]);
  });
  it("with no qualifier, offer columns of every table in the query, once each", async () => {
    const out = await suggest("select person| from per_all_people_f p join per_person_names_f n on 1 = 1");
    expect(out).toEqual(["column:PERSON_ID", "column:PERSON_NUMBER"]);
  });
  it("offers the columns of a common table before any names are loaded", async () => {
    const calls: string[] = [];
    expect(await suggest("select papf.person_| from per_all_people_f papf", source({ tables: [] }, calls))).toEqual(["column:PERSON_ID", "column:PERSON_NUMBER"]);
    expect(calls).toEqual(["PER_ALL_PEOPLE_F"]);
  });
  it("also match inside a column name from two characters on", async () => {
    expect(await suggest("select _id| from per_all_people_f")).toEqual(["column:PERSON_ID"]);
  });
  it("never asks the tenant about a table that is not in the loaded list", async () => {
    const calls: string[] = [];
    expect(await suggest("select x.| from made_up_t x", source({}, calls))).toEqual([]);
    expect(calls).toEqual([]);
  });
  it("asks about at most five tables", async () => {
    const calls: string[] = [];
    const tables = ["T1", "T2", "T3", "T4", "T5", "T6", "T7"];
    await suggest(`select | from ${tables.join(", ")}`, source({ tables }, calls));
    expect(calls).toHaveLength(5);
  });
  it("copes with a failing column lookup", async () => {
    const failing = source({ columnsOf: () => Promise.reject(new Error("offline")) });
    expect(await suggest("select p.| from per_all_people_f p", failing)).toEqual([]);
  });
  it("offer nothing for an unknown alias", async () => {
    expect(await suggest("select z.| from per_all_people_f p")).toEqual([]);
  });
});
