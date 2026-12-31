import { describe, expect, it } from "vitest";
import { MAX_SCHEMA_TABLES, openedMessage, schemaTables, withTimeout } from "../../src/ui/logic/assistant";

describe("schemaTables", () => {
  const known = ["PER_ALL_PEOPLE_F", "PER_PERSON_NAMES_F", "PAY_X"];
  it("lists the query's tables that exist in the loaded names, once each", () => {
    expect(schemaTables("select * from per_all_people_f p join per_person_names_f n on 1=1 join per_all_people_f q on 1=1", known)).toEqual(["PER_ALL_PEOPLE_F", "PER_PERSON_NAMES_F"]);
  });
  it("leaves out tables that are not in the loaded names", () => {
    expect(schemaTables("select * from made_up_t", known)).toEqual([]);
    expect(schemaTables("select * from made_up_t m join pay_x x on 1=1", known)).toEqual(["PAY_X"]);
  });
  it("gives nothing for text with no tables, and nothing when no names are loaded", () => {
    expect(schemaTables("", known)).toEqual([]);
    expect(schemaTables("select 1 from per_all_people_f", [])).toEqual([]);
  });
  it("stops at the limit", () => {
    const many = Array.from({ length: 9 }, (_, i) => `T${String(i)}`);
    expect(schemaTables(`select * from ${many.join(", ")}`, many)).toHaveLength(MAX_SCHEMA_TABLES);
  });
});

describe("openedMessage", () => {
  it("says what happened", () => {
    expect(openedMessage({ providerName: "Claude", copied: false, truncated: false })).toBe("Opened Claude with your question.");
    expect(openedMessage({ providerName: "Gemini", copied: true, truncated: false })).toContain("on the clipboard");
    expect(openedMessage({ providerName: "Claude", copied: true, truncated: true })).toContain("is on your clipboard");
  });
});

describe("withTimeout", () => {
  it("returns the work when it finishes in time", async () => {
    expect(await withTimeout(Promise.resolve("done"), 50, "late")).toBe("done");
  });
  it("returns the fallback when the work is too slow", async () => {
    expect(await withTimeout(new Promise<string>((resolve) => setTimeout(() => { resolve("done"); }, 200)), 20, "late")).toBe("late");
  });
  it("passes an error from the work on", async () => {
    await expect(withTimeout(Promise.reject(new Error("boom")), 50, "late")).rejects.toThrow("boom");
  });
});
