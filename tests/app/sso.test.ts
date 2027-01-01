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
  await app.addSsoEnvironment("Fake SSO", server.url, "/~test.person/Folder/Report.xdo");
  await app.addSsoEnvironment("No Access", server.url, "/Custom/Denied/Report.xdo");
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

const DIALOG = "[role=alertdialog]";
const run = async (sql: string): Promise<void> => {
  await app.type(sql);
  await app.press("F5");
};
const loginWindow = (action: string): Promise<unknown> => app.inMain(`const w = electron.BrowserWindow.getAllWindows().find((x) => x.getTitle() === "Sign in - localhost" && !x.webContents.isLoading()); ${action}`);
/** Agree to sign in. The fake login page sets the cookie, and then the person closes the window. */
async function signInAndRun(): Promise<void> {
  await app.click("Sign in and run", DIALOG);
  await until("the login page", () => loginWindow("return w !== undefined;"));
  await loginWindow("w.close();");
}

describe("browser sign-in", () => {
  it("asks to sign in on the first run, and has no sign-in button in the toolbar", async () => {
    await app.chooseEnvironment("Fake SSO");
    await run("select * from rows_3");
    await app.seeText(DIALOG, "You are not signed in");
    expect(await app.text(".toolbar")).not.toMatch(/sign/i);
    expect(server.logins()).toBe(0);
    await app.click("Cancel", DIALOG);
    await app.see("document.querySelector('[role=alertdialog]') === null");
    expect(server.queries).toEqual([]);
  });

  it("then runs the query in My Folders with the session's cookie and no password", async () => {
    await app.press("F5");
    await signInAndRun();
    await app.seeText(".results-head", "3 rows");
    await app.seeText(".results-panel", "Synthetic Person 2");
    expect(server.queries).toHaveLength(1);
    expect(server.logins()).toBe(1);
  });

  it("shows the Oracle error of a wrong table, keeps the sign-in, and runs the next query", async () => {
    await run("select * from bad_table");
    await app.seeText(".main", "ORA-00942");
    await run("select * from silent_bad_table");
    await app.seeText(".main", "could not run this query");
    expect(await app.evaluate("document.querySelector('.results-head') === null")).toBe(true);
    expect(await app.evaluate("document.querySelector('[role=alertdialog]') === null")).toBe(true);
    await run("select * from rows_4");
    await app.seeText(".results-head", "4 rows");
    expect(server.logins()).toBe(1);
  });

  it("says that the sign-in has ended, signs in once more and runs the query", async () => {
    server.endSessions();
    await run("select * from rows_5");
    await app.seeText(DIALOG, "Your sign-in has ended");
    await app.click("Sign in and run", DIALOG);
    // The session is continued, so the window closes by itself as soon as BI Publisher opens.
    await app.seeText(".results-head", "5 rows");
    expect(server.logins()).toBe(2);
  });

  it("says that there is no access to a report, and does not ask to sign in again", async () => {
    await app.chooseEnvironment("No Access");
    await run("select 1 as denied from dual");
    await signInAndRun();
    await app.seeText(".main", "cannot run the proxy report");
    expect(await app.evaluate("document.querySelector('[role=alertdialog]') === null")).toBe(true);
  });

  it("keeps the user name of My Folders, the cookie and the query out of the log", async () => {
    const log = await until("the log", () => {
      const text = readFileSync(join(folders.data, "logs", "diagnostics.log"), "utf8");
      return text.includes("/xmlpserver/deny.jsp") ? text : null;
    });
    expect(log).toContain("/xmlpserver/~(hidden)");
    expect(log).toContain("http.error-page");
    // The frame was stopped, and the sign-in went on.
    expect(log).toContain("signin.frame-refused");
    expect(log).not.toContain('kind="blocked"');
    expect(server.marks()).toBe(0);
    expect(log).not.toMatch(/test\.person|fake-session|rows_3|query1/);
  });
});
