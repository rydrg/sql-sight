import { describe, expect, it } from "vitest";
import { durationText, formFromSettings, queryPreview, rowsText, settingsFromForm, timeAgo } from "../../src/ui/logic/history";

describe("queryPreview", () => {
  it("puts all lines on one line, with spaces collapsed", () => {
    expect(queryPreview("\n\n  select   a,\r\n b from t\n")).toBe("select a, b from t");
  });
  it("tells two formatted queries apart", () => {
    expect(queryPreview("select\n  a\nfrom\n  t")).not.toBe(queryPreview("select\n  b\nfrom\n  t"));
  });
  it("shortens long lines with an ellipsis", () => {
    const p = queryPreview(`select ${"x".repeat(300)}`, 20);
    expect(p).toHaveLength(20);
    expect(p.endsWith("…")).toBe(true);
  });
  it("handles empty text", () => {
    expect(queryPreview("")).toBe("");
  });
});

describe("timeAgo", () => {
  const now = new Date("2026-12-15T12:00:00.000Z");
  it("describes recent times", () => {
    expect(timeAgo("2026-12-15T11:59:50.000Z", now)).toBe("Just now");
    expect(timeAgo("2026-12-15T11:55:00.000Z", now)).toBe("5 min ago");
    expect(timeAgo("2026-12-15T09:00:00.000Z", now)).toBe("3 h ago");
  });
  it("gives a date for older entries and nothing for garbage", () => {
    expect(timeAgo("2026-11-01T00:00:00.000Z", now)).toMatch(/2026/);
    expect(timeAgo("nope", now)).toBe("");
  });
  it("never shows a negative time for a clock that moved back", () => {
    expect(timeAgo("2026-12-15T12:30:00.000Z", now)).toBe("Just now");
  });
});

describe("row and duration text", () => {
  it("formats counts", () => {
    expect(rowsText(null)).toBe("Did not finish");
    expect(rowsText(1)).toBe("1 row");
    expect(rowsText(1234)).toBe("1,234 rows");
    expect(rowsText(0)).toBe("0 rows");
  });
  it("formats durations", () => {
    expect(durationText(250)).toBe("250 ms");
    expect(durationText(1500)).toBe("1.5 s");
  });
});

describe("settingsFromForm", () => {
  const good = { enabled: true, maxEntries: "1000", retentionDays: "90" };
  it("accepts good values and an empty day limit", () => {
    expect(settingsFromForm(good)).toEqual({ ok: true, settings: { enabled: true, maxEntries: 1000, retentionDays: 90 } });
    expect(settingsFromForm({ ...good, retentionDays: "  " })).toEqual({ ok: true, settings: { enabled: true, maxEntries: 1000, retentionDays: null } });
  });
  it("round-trips through the form", () => {
    const s = { enabled: false, maxEntries: 5, retentionDays: null };
    expect(settingsFromForm(formFromSettings(s))).toEqual({ ok: true, settings: s });
  });
  it.each(["", "0", "-5", "1.5", "abc", "1e3", "100001"])("refuses %j for the entry limit", (v) => {
    const r = settingsFromForm({ ...good, maxEntries: v });
    expect(!r.ok && r.errors.maxEntries).toBeTruthy();
  });
  it.each(["0", "-1", "2.5", "x", "3651"])("refuses %j for the days", (v) => {
    const r = settingsFromForm({ ...good, retentionDays: v });
    expect(!r.ok && r.errors.retentionDays).toBeTruthy();
  });
  it("reports both problems together", () => {
    const r = settingsFromForm({ enabled: true, maxEntries: "x", retentionDays: "y" });
    expect(!r.ok && Object.keys(r.errors).sort()).toEqual(["maxEntries", "retentionDays"]);
  });
});
