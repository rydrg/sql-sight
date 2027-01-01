import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import type { HttpResponse } from "../../../src/core/bip/client";
import { env, textOf, envelope, ROWS, setup, run } from "../../helpers/handlers";

describe("exportResults", () => {
  it("exports CSV through the save dialog, adds the extension, and has no notice for Dev", async () => {
    const s = setup({ chosenPath: "C:\\Users\\me\\out" });
    const q = await s.handlers.runQuery(run);
    const id = q.ok ? q.value.resultId : "";
    const r = await s.handlers.exportResults({ resultId: id, format: "csv", delimiter: ";", title: "a" });
    expect(r).toEqual({ ok: true, value: { saved: true, fileName: "out.csv", notice: null } });
    expect(s.dialogCalls).toEqual([{ defaultName: "a_DEV_20261215.csv", kind: "csv" }]);
    expect(s.written.map((w) => ({ path: w.path, data: textOf(w.data) }))).toEqual([{ path: "C:\\Users\\me\\out.csv", data: "\uFEFFA;B\r\n1;x\r\n2;y\r\n" }]);
  });
  it("leaves the byte-order mark out when asked to", async () => {
    const s = setup({ chosenPath: "C:\\Users\\me\\out" });
    const q = await s.handlers.runQuery(run);
    await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "csv", bom: false, title: "a" });
    expect(textOf(s.written[0]?.data)).toBe("A,B\r\n1,x\r\n2,y\r\n");
  });
  it("writes what an export was, never its rows, its file name or its folder, to the diagnostic log", async () => {
    const events: { event: string; fields: Record<string, unknown> }[] = [];
    const s = setup({ chosenPath: "C:\\Users\\me\\secret-folder\\people", diagnostics: (event, fields) => events.push({ event, fields: { ...fields } }) });
    const q = await s.handlers.runQuery(run);
    const id = q.ok ? q.value.resultId : "";
    await s.handlers.exportResults({ resultId: id, format: "csv", title: "a" });
    await s.handlers.exportResults({ resultId: id, format: "xlsx", rowOrder: [1], title: "a" });
    const ends = events.filter((e) => e.event === "export.end");
    expect(ends.map((e) => e.fields)).toMatchObject([
      { environmentId: "env-dev", environmentType: "dev", format: "csv", rows: 2, filtered: false, ok: true },
      { environmentId: "env-dev", environmentType: "dev", format: "xlsx", rows: 1, filtered: true, ok: true },
    ]);
    expect(typeof ends[0]?.fields["bytes"]).toBe("number");
    const text = JSON.stringify(events.filter((e) => e.event.startsWith("export.")));
    for (const secret of ["secret-folder", "people", "a.csv", ":\"x\"", ":\"y\""]) expect(text).not.toContain(secret);
  });
  it("logs a cancelled export and a failed write", async () => {
    const events: string[] = [];
    const cancelled = setup({ chosenPath: null, diagnostics: (event) => events.push(event) });
    const q1 = await cancelled.handlers.runQuery(run);
    await cancelled.handlers.exportResults({ resultId: q1.ok ? q1.value.resultId : "", format: "csv", title: "a" });
    const failing = setup({ chosenPath: "C:\\o", writerFails: true, diagnostics: (event, fields) => events.push(`${event}:${String(fields?.["ok"])}`) });
    const q2 = await failing.handlers.runQuery(run);
    await failing.handlers.exportResults({ resultId: q2.ok ? q2.value.resultId : "", format: "csv", title: "a" });
    expect(events).toContain("export.cancelled");
    expect(events).toContain("export.end:false");
  });
  it("names the file after the environment that supplied the rows, whatever the window shows", async () => {
    const s = setup({ environment: env({ type: "prod", name: "Production" }), chosenPath: "C:\\x\\out.csv" });
    const q = await s.handlers.runQuery(run);
    await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "csv", title: "active_workers.sql" });
    expect(s.dialogCalls[0]?.defaultName).toMatch(/^active_workers_PROD_\d{8}\.csv$/);
  });
  it("flags Prod exports with a notice and an Export info sheet in XLSX", async () => {
    const s = setup({ environment: env({ type: "prod", name: "Production" }), chosenPath: "C:\\x\\out.xlsx" });
    const q = await s.handlers.runQuery(run);
    const r = await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "xlsx", title: "a" });
    expect(r.ok && r.value.notice).toMatch(/data from Prod \("Production"\)/);
    const data = s.written[0]?.data;
    expect(data).toBeInstanceOf(Uint8Array);
    const files = unzipSync(data as Uint8Array);
    expect(strFromU8(files["xl/workbook.xml"] ?? new Uint8Array())).toContain("Export info");
    expect(strFromU8(files["xl/worksheets/sheet2.xml"] ?? new Uint8Array())).toContain("Production");
  });
  it("adds no info sheet for non-Prod XLSX", async () => {
    const s = setup({ chosenPath: "C:\\x\\out.xlsx" });
    const q = await s.handlers.runQuery(run);
    await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "xlsx", title: "a" });
    expect(strFromU8(unzipSync(s.written[0]?.data as Uint8Array)["xl/workbook.xml"] ?? new Uint8Array())).not.toContain("Export info");
  });
  it("exports only the chosen rows, in the chosen order", async () => {
    const s = setup({ chosenPath: "C:\\x\\out.csv" });
    const q = await s.handlers.runQuery(run);
    const id = q.ok ? q.value.resultId : "";
    const r = await s.handlers.exportResults({ resultId: id, format: "csv", title: "a", rowOrder: [1, 0, 1] });
    expect(r.ok).toBe(true);
    expect(textOf(s.written[0]?.data)).toBe("\uFEFFA,B\r\n2,y\r\n1,x\r\n2,y\r\n");
  });
  it("exports no data rows for an empty selection", async () => {
    const s = setup({ chosenPath: "C:\\x\\out.csv" });
    const q = await s.handlers.runQuery(run);
    await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "csv", title: "a", rowOrder: [] });
    expect(textOf(s.written[0]?.data)).toBe("\uFEFFA,B\r\n");
  });
  it("refuses row positions outside the result, and shows no dialog", async () => {
    const s = setup({ chosenPath: "C:\\x\\out.csv" });
    const q = await s.handlers.runQuery(run);
    const r = await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "csv", title: "a", rowOrder: [0, 2] });
    expect(r).toMatchObject({ ok: false, error: { kind: "invalid_rows" } });
    expect(s.dialogCalls).toHaveLength(0);
    expect(s.written).toHaveLength(0);
  });
  it("notes the subset in a Prod XLSX Export info sheet", async () => {
    const s = setup({ environment: env({ type: "prod", name: "Production" }), chosenPath: "C:\\x\\out.xlsx" });
    const q = await s.handlers.runQuery(run);
    await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "xlsx", title: "a", rowOrder: [1] });
    const sheet = strFromU8(unzipSync(s.written[0]?.data as Uint8Array)["xl/worksheets/sheet2.xml"] ?? new Uint8Array());
    expect(sheet).toContain("Rows in the full result");
  });
  it("does nothing when the dialog is cancelled", async () => {
    const s = setup({ chosenPath: null });
    const q = await s.handlers.runQuery(run);
    const r = await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "csv", title: "a" });
    expect(r).toEqual({ ok: true, value: { saved: false, fileName: null, notice: null } });
    expect(s.written).toHaveLength(0);
  });
  it("fails for an unknown or expired result, and shows no dialog", async () => {
    const s = setup();
    expect(await s.handlers.exportResults({ resultId: "nope", format: "csv", title: "a" })).toMatchObject({ ok: false, error: { kind: "not_found" } });
    expect(s.dialogCalls).toHaveLength(0);
  });
  it("keeps one result for each tab, until the tab gets a new one or closes", async () => {
    const s = setup();
    const go = async (tabId: string, n: number): Promise<string> => {
      const q = await s.handlers.runQuery({ ...run, tabId, requestId: `r${String(n)}` });
      return q.ok ? q.value.resultId : "";
    };
    const canExport = async (resultId: string): Promise<boolean> => (await s.handlers.exportResults({ resultId, format: "csv", title: "a" })).ok;
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push(await go(`tab-${String(i)}`, i));
    expect(await Promise.all(ids.map(canExport))).toEqual([true, true, true, true, true, true]);
    const newer = await go("tab-0", 9);
    expect(await canExport(ids[0] ?? "")).toBe(false);
    expect(await canExport(newer)).toBe(true);
    await s.handlers.closeTab({ tabId: "tab-1" });
    expect(await canExport(ids[1] ?? "")).toBe(false);
    expect(await canExport(ids[2] ?? "")).toBe(true);
  });
  it("keeps the last result when a later run of the tab fails", async () => {
    let answer: HttpResponse = { status: 200, body: envelope(ROWS) };
    const s = setup({ respond: () => Promise.resolve(answer) });
    const q = await s.handlers.runQuery(run);
    answer = { status: 500, body: "" };
    expect((await s.handlers.runQuery({ ...run, requestId: "later" })).ok).toBe(false);
    expect((await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "csv", title: "a" })).ok).toBe(true);
  });
  it.each(["\\\\server\\share\\a.csv", "relative.csv", "C:\\..\\..\\a.csv", "C:\\a.csv:stream"])("refuses the dialog path %j", async (chosenPath) => {
    const s = setup({ chosenPath });
    const q = await s.handlers.runQuery(run);
    const r = await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "csv", title: "a" });
    expect(r).toMatchObject({ ok: false, error: { kind: "invalid_path" } });
    expect(s.written).toHaveLength(0);
  });
  it("reports a write failure in plain words without the system error text", async () => {
    const s = setup({ writerFails: true });
    const q = await s.handlers.runQuery(run);
    const r = await s.handlers.exportResults({ resultId: q.ok ? q.value.resultId : "", format: "csv", title: "a" });
    expect(r).toMatchObject({ ok: false, error: { kind: "io" } });
    expect(JSON.stringify(r)).not.toContain("secret");
  });
});

describe("readClipboard", () => {
  it("returns the clipboard text", async () => {
    expect(await setup().handlers.readClipboard({})).toEqual({ ok: true, value: { text: "A1\nB2" } });
  });
  it("fails with a plain message when the clipboard cannot be read", async () => {
    const r = await setup({ clipboardFails: true }).handlers.readClipboard({});
    expect(r).toEqual({ ok: false, error: { kind: "clipboard", message: "The clipboard could not be read." } });
  });
});
