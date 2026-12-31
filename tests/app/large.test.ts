import { statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppFolders, RunningApp, until } from "./helpers/app";
import { startReportServer } from "./helpers/reportServer";
import type { ReportServer } from "./helpers/reportServer";

let folders: AppFolders;
let server: ReportServer;
let app: RunningApp;

beforeAll(async () => {
  folders = new AppFolders();
  server = await startReportServer();
  app = await RunningApp.start(folders, server.keyHash);
  await app.evaluate("(async () => { const p = await sqlsight.getPreferences({}); await sqlsight.savePreferences({ preferences: { ...p.value, rowLimit: 1000000 } }); })()");
  await app.addEnvironments(server.url);
  await app.chooseEnvironment("Fake Dev");
});
afterAll(async () => {
  try {
    await app.removeEnvironments();
  } finally {
    await app.stop();
    server.close();
    folders.remove();
  }
});

/** Record the longest time in which the main process did nothing else. */
const watch = (): Promise<unknown> =>
  app.inMain("clearInterval(globalThis.beat); globalThis.longest = 0; let last = performance.now(); globalThis.beat = setInterval(() => { const now = performance.now(); globalThis.longest = Math.max(globalThis.longest, now - last); last = now; }, 5);");
const longest = async (): Promise<number> => Number(await app.inMain("return globalThis.longest;"));
const run = async (sql: string, shows: string): Promise<void> => {
  await app.type(sql);
  await app.press("F5");
  await app.see(`document.querySelector('.results-head')?.innerText.includes(${JSON.stringify(shows)}) === true && document.querySelector('.is-previous') === null`, 60_000);
};

describe("a large result", () => {
  it("does not stop the app from answering, and can be exported", async () => {
    await watch();
    await run("select * from rows_50000 wide", "50,000 rows");
    // A busy test computer needs some room: the target of the review is 100 ms.
    const reading = await longest();
    console.log("main process, reading 50,000 rows:", Math.round(reading), "ms");
    expect(reading).toBeLessThan(400);

    const path = join(folders.files, "large.xlsx");
    await app.inMain(`electron.dialog.showSaveDialog = async () => ({ canceled: false, filePath: ${JSON.stringify(path)} });`);
    await watch();
    await app.click("Export XLSX", ".results-head");
    await app.seeText(".results-panel", "Saved large.xlsx", 60_000);
    const exporting = await longest();
    console.log("main process, exporting 50,000 rows:", Math.round(exporting), "ms");
    expect(exporting).toBeLessThan(400);
    expect(statSync(path).size).toBeGreaterThan(500_000);
  });

  it("keeps the older result, and says why, when a reply is too large", async () => {
    await app.type("select * from rows_300000 wide");
    await app.press("F5");
    await app.seeText(".results", "The result is too large for SQL Sight. Select fewer columns, or lower the row limit.", 60_000);
    await app.seeText(".results", "Previous result");
    await app.seeText(".results-head", "50,000 rows");
  });

  it("gives the memory back when a small result takes its place", async () => {
    await run("select * from rows_40", "40 rows");
    const used = await until("less memory in use", async () => {
      const heap = Number(await app.inMain("const m = process.memoryUsage(); return m.heapUsed + m.external;"));
      return heap < 120 * 1024 * 1024 ? heap : null;
    }, 30_000);
    console.log("main process, memory after a small result:", Math.round(used / 1024 / 1024), "MB");
  });
});
