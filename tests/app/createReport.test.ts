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
  await app.addSsoEnvironment("New SSO", server.url, "");
  await app.addSsoEnvironment("New Basic", server.url, "", "basic");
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

const DIALOG = "[role=dialog]";
const pathOnScreen = "[...document.querySelectorAll('.env-editor input')].map((i) => i.value).find((v) => v.endsWith('.xdo')) ?? ''";
async function openForm(name: string): Promise<void> {
  await app.click("Settings");
  await app.click("Environments");
  await app.click(name, ".env-list");
  await app.click("Create Report");
  await app.seeText(DIALOG, "they will be overwritten");
}

describe("create the report", () => {
  it("writes nothing until the person says so", async () => {
    await openForm("New SSO");
    expect(await app.text(DIALOG)).toContain("helper report and data model");
    await app.click("Cancel", DIALOG);
    await app.see(`document.querySelector('${DIALOG}') === null`);
    expect(server.uploads).toEqual([]);
    expect(server.logins()).toBe(0);
  });

  it("signs in, creates both objects in My Folders and fills in the path", async () => {
    // A script click does not give the focus, as a real one does.
    await app.evaluate("document.querySelector('.path-row button').focus()");
    await app.click("Create Report");
    await app.click("Create", DIALOG);
    const login = (action: string) => app.inMain(`const w = electron.BrowserWindow.getAllWindows().find((x) => x.getTitle() === "Sign in - localhost" && !x.webContents.isLoading()); ${action}`);
    await until("the login page", () => login("return w !== undefined;"));
    await login("w.close();");
    await app.seeText(".fui-Toaster", "Select Save to keep it");
    expect(server.uploads).toEqual(["/~test.person/SQL Sight/SQLSight_DM_v2.xdm", "/~test.person/SQL Sight/SQLSight_Report_v2.xdo"]);
    expect(await app.evaluate("document.activeElement?.textContent")).toBe("Create Report…");
    const made = "/~test.person/SQL Sight/SQLSight_Report_v2.xdo";
    expect(await app.evaluate(pathOnScreen)).toBe(made);
    const savedPath = "(async () => (await sqlsight.listEnvironments({})).value.environments.find((e) => e.name === 'New SSO').reportPath)()";
    expect(await app.evaluate(savedPath)).toBe("");
    await app.click("Save", ".env-editor-actions");
    await app.see(`(async () => (await ${savedPath}) === ${JSON.stringify(made)})()`);
  });

  it("runs a query that is too long for one parameter", async () => {
    const answer = await app.evaluate(`(async () => {
      const env = (await sqlsight.listEnvironments({})).value.environments.find((e) => e.name === "New SSO");
      const sql = "select '" + "é".repeat(40000) + "' as a from rows_6";
      const r = await sqlsight.runQuery({ requestId: "long1", environmentId: env.id, tabId: "tab-long", sql, binds: {} });
      return r.ok ? "ok" : r.error.message;
    })()`);
    expect(answer).toBe("ok");
    expect(server.queries.at(-1)).toMatch(/^select 'é{40000}' as a from rows_6\nFETCH FIRST \d+ ROWS ONLY$/);
  });

  it("creates them under Custom with Basic Auth, and replaces them the second time", async () => {
    await app.click("New Basic", ".env-list");
    for (const round of [1, 2]) {
      await app.click("Create Report");
      await app.seeText(DIALOG, "/~test.user/SQL Sight");
      expect(await app.text(DIALOG)).toContain(server.url);
      expect(await app.text(DIALOG)).not.toContain("limit who can open the folder");
      await app.evaluate(`document.querySelectorAll('${DIALOG} input[type=radio]')[1].click()`);
      await app.seeText(DIALOG, "limit who can open the folder");
      await app.click("Create", DIALOG);
      // The second time the form is saved first, so the path is the same.
      await app.seeText(".fui-Toaster", `/Custom/SQL Sight/SQLSight_Report_v2.xdo, and the connection works. The report path is ${round === 1 ? "updated" : "the same as before"}`);
      expect(server.uploads.slice(2), `round ${String(round)}`).toEqual(["/Custom/SQL Sight/SQLSight_DM_v2.xdm", "/Custom/SQL Sight/SQLSight_Report_v2.xdo"]);
    }
  });
});
