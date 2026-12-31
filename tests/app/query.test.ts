import { readFileSync } from "node:fs";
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
  await app.addEnvironments(server.url);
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

/** Answer the next Save dialog, and give back the file name it offered. */
async function exportTo(path: string, button: string): Promise<string> {
  await app.inMain(`globalThis.offered = null; electron.dialog.showSaveDialog = async (...args) => { globalThis.offered = args.at(-1).defaultPath; return { canceled: false, filePath: ${JSON.stringify(path)} }; };`);
  await app.click(button, ".results-head");
  return await until("the Save dialog", async () => {
    const offered = await app.inMain("return globalThis.offered;");
    return typeof offered === "string" ? offered : null;
  });
}

describe("running a query", () => {
  it("shows the rows and exports them", async () => {
    await app.chooseEnvironment("Fake Dev");
    await app.type("select * from rows_3");
    await app.press("F5");
    await app.seeText(".results-head", "3 rows");
    await app.seeText(".results-panel", "Synthetic Person 2");
    expect(server.queries.at(-1)).toContain("select * from rows_3");

    const path = join(folders.files, "people.csv");
    expect(await exportTo(path, "Export CSV")).toMatch(/_DEV_\d{8}\.csv$/);
    // The file is there, but empty, before its rows are.
    const csv = await until("the exported file", () => readFileSync(path, "utf8") || null);
    expect(csv).toContain("Synthetic Person 0");
    expect(csv.trim().split(/\r?\n/)).toHaveLength(4);
  });

  it("stops when the person says so, and can run again", async () => {
    await app.type("select * from no_answer");
    await app.press("F5");
    await until("the request", () => server.queries.at(-1)?.includes("no_answer"));
    await app.click("Stop", ".main");
    await app.see("!document.querySelector('.main').innerText.includes('Running')");
    await app.type("select * from rows_2");
    await app.press("F5");
    await app.seeText(".results-head", "2 rows");
  });

  it("shows an Oracle error", async () => {
    await app.type("select * from bad_table");
    await app.press("F5");
    await app.seeText(".main", "ORA-00942");
  });

  it("keeps the environment of the rows when the tab moves to another one", async () => {
    await app.chooseEnvironment("Fake Prod");
    await app.type("select * from rows_4");
    await app.press("F5");
    await app.seeText(".results-head", "4 rows");
    await app.chooseEnvironment("Fake Dev");
    expect(await app.text(".results-source")).toBe("from PROD");
    expect(await exportTo(join(folders.files, "prod.csv"), "Export CSV")).toMatch(/_PROD_\d{8}\.csv$/);
  });
});
