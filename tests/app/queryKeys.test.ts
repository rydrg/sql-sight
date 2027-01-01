import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppFolders, RunningApp, sleep, until } from "./helpers/app";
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
  await app.chooseEnvironment("Fake Dev");
  // Keep what a screen reader is told.
  await app.evaluate("window.said = []; new MutationObserver(() => { const t = document.querySelector('.run-announcement').innerText.trim(); if (window.said.at(-1) !== t) window.said.push(t); }).observe(document.querySelector('.run-announcement'), { subtree: true, childList: true, characterData: true });");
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

const region = (name: string): string => `document.activeElement?.closest('[data-region]')?.dataset.region === "${name}"`;
/** The text of the cell that a screen reader is told about. */
const CURRENT = "(() => { const e = document.activeElement; const c = document.getElementById(e?.getAttribute('aria-activedescendant') ?? ''); return c === null ? null : [c.getAttribute('role'), c.getAttribute('aria-colindex'), c.innerText.trim()].join('|'); })()";
const current = (wanted: string): Promise<void> => app.see(`${CURRENT} === ${JSON.stringify(wanted)}`);

describe("a query with the keyboard", () => {
  it("runs a query, reads the results, sorts them and exports them", async () => {
    await app.type("select * from rows_3");
    await app.evaluate("window.said = [];");
    await app.press("F5");
    await app.seeText(".results-head", "3 rows");
    await until("both messages", async () => (await app.evaluate("window.said.length")) === 2);
    expect(await app.evaluate("window.said[0]")).toBe("Query started");
    expect(await app.evaluate("window.said[1]")).toMatch(/^3 rows in \d+\.\d seconds?$/);

    await app.press("F6");
    await app.see(region("results"));
    await current("gridcell|2|10000");
    await app.press("ArrowRight");
    await app.press("ArrowDown");
    await current("gridcell|3|Synthetic Person 1");
    await app.press("ArrowUp");
    await app.press("ArrowUp");
    await current("columnheader|3|FULL_NAME");
    await app.press("Enter");
    await app.press("Enter");
    await app.see("document.querySelector('.grid-head-cell.selected')?.getAttribute('aria-sort') === 'descending'");
    await app.press("ArrowDown");
    await current("gridcell|3|Synthetic Person 2");

    await app.inMain("globalThis.offered = null; electron.dialog.showSaveDialog = async (...args) => { globalThis.offered = args.at(-1).defaultPath; return { canceled: true }; };");
    await until("the export button", async () => {
      await app.press("Tab", "shift");
      return (await app.evaluate("document.activeElement?.innerText.startsWith('Export') === true")) === true;
    });
    await app.press("Enter");
    await until("the Save dialog", async () => typeof (await app.inMain("return globalThis.offered;")) === "string");
  });

  it("runs the statement at the cursor, or the selected text, and says which one", async () => {
    const before = server.queries.length;
    await app.type("select * from rows_3;\nselect * from rows_4;\nselect * from rows_5");
    await app.press("F5");
    await app.seeText(".results-head", "5 rows");
    await app.seeText(".results-bar", "Statement 3 of 3");
    await app.press("ArrowUp");
    await app.press("F5");
    await app.seeText(".results-head", "4 rows");
    await app.seeText(".results-bar", "Statement 2 of 3");
    await app.press("a", "ctrl");
    await app.press("F5");
    await app.seeText(".results-head", "3 rows");
    await app.seeText(".results-bar", "Statement 1 of 3 in the selection");
    await app.press("ArrowRight");
    await app.press("ArrowUp", "shift");
    await app.press("F5");
    await app.seeText(".results-head", "5 rows");
    await app.seeText(".results-bar", "Selected text");
    // Each run sent one statement, and no semicolon.
    const sent = server.queries.slice(before).map((sql) => sql.split("\n")[0]);
    expect(sent).toEqual(["select * from rows_5", "select * from rows_4", "select * from rows_3", "select * from rows_5"]);
    expect(server.queries.slice(before).join("")).not.toContain(";");
  });

  it("asks only for the bind values of the statement that runs", async () => {
    await app.type("select * from rows_3 where a = :first;\nselect * from rows_4 where b = :second");
    await app.press("F5");
    await app.seeText("[role=dialog]", "second");
    expect(await app.text("[role=dialog]")).not.toContain("first");
    await app.click("Cancel", "[role=dialog]");
  });

  it("says little about a query that waits, and once that it stopped or failed", async () => {
    await app.evaluate("window.said = [];");
    await app.type("select * from no_answer");
    await app.press("F5");
    await sleep(3200);
    expect(await app.evaluate("window.said")).toEqual(["Query started"]);
    await app.click("Stop", ".main");
    await until("the message", async () => (await app.evaluate("window.said.at(-1)")) === "Query stopped");
    await app.type("select * from bad_table");
    await app.press("F5");
    await until("the message", async () => (await app.evaluate("window.said.at(-1)")) === "Query failed");
    await app.press("F6");
    await app.see("document.activeElement?.innerText.includes('ORA-00942') === true");
  });

  it("runs with F5 also when the focus is not in the editor, and with Ctrl+Enter", async () => {
    await app.type("select * from rows_4");
    await app.evaluate("document.querySelector('.toolbar select').focus()");
    await app.press("F5");
    await app.seeText(".results-head", "4 rows");
    const before = server.queries.length;
    await app.type("select * from rows_5");
    await app.press("Enter", "ctrl");
    await app.seeText(".results-head", "5 rows");
    expect(server.queries.length).toBe(before + 1);
  });

  it.each([["Set Row Limit…", "Row Limit"], ["Set Timeout…", "Timeout"]])("%s opens the same editor as the toolbar", async (command, label) => {
    await app.click("Code", ".rail");
    await app.click("Query", ".menubar");
    await app.click(command, "[role=menu]");
    await app.see(`document.querySelector('.pill-editor')?.getAttribute('aria-label') === "${label} for the next run" && document.activeElement?.closest('.pill-editor') != null`);
    await app.press("a", "ctrl");
    await app.insert("7");
    await app.press("Enter");
    await app.see(`[...document.querySelectorAll('.pill-button')].some((e) => e.innerText.startsWith("${label}: 7"))`);
  });
});
