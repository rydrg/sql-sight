import { describe, expect, it } from "vitest";
import { DEFAULT_APPLICATIONS } from "../../src/core/metadata/names";
import { applicationRows, cacheText, dateText, dateTimeText, joinNames, moduleOf, notLoaded, prefixDraft, selectColumns, selectStatement } from "../../src/ui/logic/metadata";

describe("applicationRows", () => {
  it("gives one row per application with its prefixes and load info", () => {
    const rows = applicationRows(DEFAULT_APPLICATIONS, [{ id: "hcm", loadedAt: "2026-12-15T10:00:00.000Z", count: 12 }]);
    expect(rows.map((r) => r.name)).toEqual(["HCM", "Financials", "Supply Chain", "Common features"]);
    expect(rows[0]?.prefixText.startsWith("PER_; PAY_; BEN_;")).toBe(true);
    expect(rows[0]?.info.count).toBe(12);
    expect(rows[1]?.info).toEqual({ id: "financials", loadedAt: null, count: 0 });
  });
});

describe("cacheText and dateText", () => {
  it("describes a cache", () => {
    expect(cacheText({ id: "hcm", loadedAt: null, count: 0 })).toBe("Not loaded");
    expect(cacheText({ id: "hcm", loadedAt: "2026-12-15T10:00:00.000Z", count: 0 })).toBe("0 names");
    expect(cacheText({ id: "hcm", loadedAt: "2026-12-15T10:00:00.000Z", count: 1 })).toBe("1 name");
    expect(cacheText({ id: "hcm", loadedAt: "2026-12-15T10:00:00.000Z", count: 12345 })).toBe("12,345 names");
  });
  it("formats the date, or a dash", () => {
    expect(dateText(null)).toBe("-");
    expect(dateText("nope")).toBe("-");
    expect(dateText("2026-12-15T10:00:00.000Z")).toMatch(/2026/);
  });
});

describe("notLoaded and joinNames", () => {
  it("lists the applications without a cache", () => {
    expect(notLoaded([
      { id: "hcm", loadedAt: "2026-12-15T10:00:00.000Z", count: 1 },
      { id: "financials", loadedAt: null, count: 0 },
      { id: "scm", loadedAt: null, count: 0 },
    ])).toEqual(["Financials", "Supply Chain"]);
  });
  it("joins names in plain words", () => {
    expect(joinNames([])).toBe("");
    expect(joinNames(["A"])).toBe("A");
    expect(joinNames(["A", "B"])).toBe("A and B");
    expect(joinNames(["A", "B", "C"])).toBe("A, B and C");
  });
});

describe("prefixDraft", () => {
  it("puts a semicolon after each prefix", () => {
    expect(prefixDraft(["PER_", "PAY_"])).toBe("PER_; PAY_;");
    expect(prefixDraft([])).toBe("");
  });
  it("can be read back by the prefix parser", async () => {
    const { parsePrefixes } = await import("../../src/core/metadata/names");
    expect(parsePrefixes(prefixDraft(["PER_", "PAY_", "HR_"]))).toEqual({ ok: true, prefixes: ["PER_", "PAY_", "HR_"] });
  });
});

describe("selectStatement", () => {
  it("selects everything from the table on two lines", () => {
    expect(selectStatement("PER_ALL_PEOPLE_F")).toBe("SELECT *\nFROM PER_ALL_PEOPLE_F");
  });
  it("is a query the SELECT-only check accepts", async () => {
    const { validateSelectOnly } = await import("../../src/core/sql/validator");
    expect(validateSelectOnly(selectStatement("PER_ALL_PEOPLE_F")).ok).toBe(true);
  });
});

describe("moduleOf and selectColumns", () => {
  const settings = [
    { id: "hcm" as const, prefixes: ["PER_", "PAY_"] },
    { id: "financials" as const, prefixes: ["AP_"] },
  ];
  it("finds the module a name belongs to", () => {
    expect(moduleOf("PER_ALL_PEOPLE_F", settings)).toBe("hcm");
    expect(moduleOf("AP_INVOICES_ALL", settings)).toBe("financials");
    expect(moduleOf("OTHER_T", settings)).toBeNull();
  });
  it("lists the columns one per line", () => {
    expect(selectColumns("T", ["A", "B"], 4)).toBe("SELECT\n    A,\n    B\nFROM T");
    expect(selectColumns("T", [], 2)).toBe("SELECT *\nFROM T");
  });
});

describe("dateTimeText", () => {
  it("shows the date and the time, or a dash", () => {
    expect(dateTimeText(null)).toBe("-");
    expect(dateTimeText("nope")).toBe("-");
    expect(dateTimeText("2026-12-30T10:05:00.000Z")).toMatch(/2026.*\d{1,2}[:.]\d{2}/);
  });
});
