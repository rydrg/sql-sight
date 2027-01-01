import { DEFAULT_PREFERENCES } from "../../../src/core/preferences/preferences";
import { unpackResult } from "../../../src/core/results/resultWork";
import { describe, expect, it } from "vitest";
import { textOf, envelope, setup, run } from "../../helpers/handlers";

describe("storage and settings hooks", () => {
  it("reports where the app keeps its files", async () => {
    const r = await setup().handlers.getStoragePaths({});
    expect(r.ok && r.value.logs).toBe("C:\\data\\logs");
  });
  it("opens a folder it knows by name, and nothing else", async () => {
    const s = setup();
    expect(await s.handlers.openStorageFolder({ target: "metadata" })).toEqual({ ok: true, value: null });
    expect(s.openedFolders).toEqual(["C:\\data\\metadata"]);
    // A name outside the list never reaches the explorer.
    const bad = await s.handlers.openStorageFolder({ target: "C:\\Windows" as never });
    expect(bad.ok).toBe(false);
    expect(s.openedFolders).toHaveLength(1);
  });
  it("tells the shell when preferences were saved, so the diagnostic switch can follow", async () => {
    const s = setup();
    await s.handlers.savePreferences({ preferences: { ...DEFAULT_PREFERENCES, diagnosticsEnabled: false } });
    expect(s.savedPrefs.map((p) => p.diagnosticsEnabled)).toEqual([false]);
  });
});

describe("result rows never reach the disk by themselves", () => {
  // Distinct values that appear only in the query results, never in the query, an error or a setting.
  const [ALPHA, BRAVO, CHARLIE] = ["ROWMARK-ALPHA-7731", "ROWMARK-BRAVO-9942", "ROWMARK-CHARLIE-1208"] as const;
  const MARKERS = [ALPHA, BRAVO, CHARLIE];
  const rows = `<ROWSET><QUERY1>q</QUERY1><ROW><A>${ALPHA}</A><B>${BRAVO}</B></ROW><ROW><A>${CHARLIE}</A><B>z</B></ROW></ROWSET>`;

  /** Everything the shell wrote through its file port, as one string, plus the history rows. */
  function everythingWritten(s: ReturnType<typeof setup>): string {
    return [...s.files.files.entries()].map(([path, text]) => `${path}\n${text}`).join("\n") + "\n" + JSON.stringify(s.store.rows) + "\n" + s.written.map((w) => String(w.data)).join("\n");
  }

  it("keeps rows out of every file after a run, a metadata load, saves and a session write", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 200, body: envelope(rows) }) });
    const ran = await s.handlers.runQuery({ ...run, sql: "select a, b from t" });
    // The rows did come back to the window: the test would pass for the wrong reason otherwise.
    expect(ran.ok && JSON.stringify(unpackResult(ran.value.packed).rows)).toContain(MARKERS[0]);
    await s.handlers.runQuery({ ...run, requestId: "r2", sql: "select a, b from t" });
    await s.handlers.writeAutosave({ docId: "t1", kind: "untitled", text: "select a, b from t" });
    await s.handlers.saveSession({ session: { schemaVersion: 1, activeTabId: "t1", tabs: [{ id: "t1", title: "Untitled-1", filePath: null, environmentId: "env-dev" }] } });
    await s.handlers.savePreferences({ preferences: { ...DEFAULT_PREFERENCES } });
    const written = everythingWritten(s);
    for (const marker of MARKERS) expect(written).not.toContain(marker);
    // And something was written, so the scan is looking at real output.
    expect(written).toContain("select a, b from t");
  });
  it("keeps rows out of the files when a run fails after rows arrived, and when it is truncated", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 200, body: envelope(rows) }) });
    await s.handlers.runQuery({ ...run, sql: "select a, b from t", rowLimit: 1 });
    const bad = setup({ respond: () => Promise.resolve({ status: 500, body: `<fault>${ALPHA}</fault>` }) });
    await bad.handlers.runQuery({ ...run, sql: "select a, b from t" });
    for (const marker of MARKERS) {
      expect(everythingWritten(s)).not.toContain(marker);
      expect(everythingWritten(bad)).not.toContain(marker);
    }
  });
  it("writes rows only when the person exports them", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 200, body: envelope(rows) }), chosenPath: "C:\\Users\\me\\out.csv" });
    const ran = await s.handlers.runQuery({ ...run, sql: "select a, b from t" });
    expect(ran.ok).toBe(true);
    expect(s.written).toHaveLength(0);
    if (!ran.ok) return;
    await s.handlers.exportResults({ resultId: ran.value.resultId, format: "csv", title: "a" });
    expect(s.written).toHaveLength(1);
    expect(textOf(s.written[0]?.data)).toContain(MARKERS[0]);
  });
});
