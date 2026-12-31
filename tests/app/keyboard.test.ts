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

const TABS = "document.querySelectorAll('.tabstrip [role=tab]').length";
const IN_EDITOR = "document.activeElement?.closest('.monaco-editor') != null";
const NO_DIALOG = "document.querySelector('[aria-modal=true]') === null";
const region = (name: string): string => `document.activeElement?.closest('[data-region]')?.dataset.region === "${name}"`;
/** The text of the cell that a screen reader is told about. */
const CURRENT = "(() => { const e = document.activeElement; const c = document.getElementById(e?.getAttribute('aria-activedescendant') ?? ''); return c === null ? null : [c.getAttribute('role'), c.getAttribute('aria-colindex'), c.innerText.trim()].join('|'); })()";
const current = (wanted: string): Promise<void> => app.see(`${CURRENT} === ${JSON.stringify(wanted)}`);

/** Press Tab many times and Ctrl+N once. Then close with Escape. */
async function expectToBlockThePage(title: string): Promise<void> {
  await app.seeText("[aria-modal=true] h2", title);
  await app.see("document.activeElement?.closest('[aria-modal=true]') != null");
  const tabs = await app.evaluate(TABS);
  for (let i = 0; i < 20; i += 1) {
    await app.press("Tab", i > 12 ? "shift" : "none");
    expect(await app.evaluate("document.activeElement?.closest('[aria-modal=true]') != null"), `focus after Tab ${String(i + 1)} in "${title}"`).toBe(true);
  }
  await app.press("n", "ctrl");
  await app.press("F6");
  await sleep(100);
  expect(await app.evaluate(TABS)).toBe(tabs);
  expect(await app.evaluate("document.activeElement?.closest('[aria-modal=true]') != null")).toBe(true);
  // The page behind is hidden from screen readers.
  await app.see("document.querySelector('.app').closest('[aria-hidden=true], [inert]') !== null || [...document.querySelectorAll('.app > *')].every((e) => e.closest('[aria-hidden=true], [inert]') !== null)");
  await app.press("Escape");
  await app.see(NO_DIALOG);
}

describe("a dialog", () => {
  it("blocks the page behind it and gives the focus back", async () => {
    await app.type("select * from rows_3");
    await app.press("w", "ctrl");
    await expectToBlockThePage("Save Untitled-1 before you close it?");
    await app.see(IN_EDITOR);

    await app.click("Help");
    await app.click("About");
    await expectToBlockThePage("SQL Sight");
    await app.see(IN_EDITOR);

    await app.click("Help");
    await app.click("Keyboard Shortcuts");
    await expectToBlockThePage("Keyboard Shortcuts");
    await app.see(IN_EDITOR);

    await app.click("Ask AI");
    await expectToBlockThePage("Ask");
    await app.see(IN_EDITOR);

    await app.type("select * from t where a = :a and b = :b");
    await app.press("F5");
    await expectToBlockThePage("Values for the Query's Binds");
    await app.see(IN_EDITOR);
  });
});

describe("tabs and lists", () => {
  const SELECTED = "document.querySelector('.tabstrip [aria-selected=true] .tab-title').innerText";
  it("change with Ctrl+Tab, with the arrow keys and with Delete, and the window has the name of the tab", async () => {
    await app.press("n", "ctrl");
    await app.press("n", "ctrl");
    await app.see(`${TABS} === 3 && ${SELECTED} === "Untitled-3"`);
    await app.press("Tab", "ctrl");
    await app.see(`${SELECTED} === "Untitled-1" && ${IN_EDITOR}`);
    await app.see("document.title === 'Untitled-1 - Fake Dev (DEV) - SQL Sight'");
    await app.press("Tab", "shiftCtrl");
    await app.see(`${SELECTED} === "Untitled-3"`);
    await app.evaluate("document.querySelector('.tabstrip [aria-selected=true]').focus()");
    await app.press("ArrowLeft");
    await app.see(`${SELECTED} === "Untitled-2"`);
    await app.evaluate("document.querySelector('.tabstrip [aria-selected=true]').focus()");
    await app.press("Delete");
    await app.see(`${TABS} === 2`);
    await app.click("Untitled-3", ".tabstrip");
    await app.press("w", "ctrl");
    await app.see(`${TABS} === 1`);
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
});

describe("menus", () => {
  it("work with the keyboard only", async () => {
    await app.press("Alt");
    await app.see("document.activeElement?.innerText === 'File' && document.querySelectorAll('.menubar .show-keys .access-key').length === 5");
    await app.press("ArrowDown");
    await app.see("document.activeElement?.innerText.startsWith('New Tab') === true");
    await app.press("ArrowRight");
    await app.see("document.activeElement?.innerText.startsWith('Undo') === true");
    await app.press("ArrowLeft");
    await app.see("document.activeElement?.innerText.startsWith('New Tab') === true");
    await app.press("ArrowDown");
    await app.see("document.activeElement?.innerText.startsWith('Open') === true");
    await app.press("Escape");
    await app.see(`document.querySelector('[role=menu]') === null && ${IN_EDITOR}`);
  });
  it("do a command with Alt and two letters", async () => {
    const before = Number(await app.evaluate(TABS));
    await app.press("Alt");
    await app.press("f");
    await app.see("document.querySelector('[role=menu] .show-keys .access-key')?.innerText === 'N'");
    await app.press("n");
    await app.see(`${TABS} === ${String(before + 1)} && document.querySelector('[role=menu]') === null && ${IN_EDITOR}`);
    // With Alt held, as Alt+F. C is Close Tab.
    await app.press("f", "alt");
    await app.see("document.activeElement?.closest('[role=menu]') != null");
    await app.press("c");
    await app.see(`${TABS} === ${String(before)} && document.querySelector('[role=menu]') === null`);
  });
  it("go back to the editor with Escape or a second Alt, and the letters are no longer underlined", async () => {
    for (const key of ["Escape", "Alt"] as const) {
      await app.press("Alt");
      await app.see("document.activeElement?.innerText === 'File'");
      await app.press(key);
      await app.see(`${IN_EDITOR} && document.querySelector('.show-keys') === null`);
    }
  });
  it("have Format in the Edit menu, before the settings", async () => {
    await app.click("Edit");
    await app.see("document.querySelector('[role=menu]') !== null");
    const items = String(await app.evaluate("[...document.querySelectorAll('[role=menuitem]')].map((e) => e.innerText.split('\\n')[0]).join('|')"));
    expect(items).toMatch(/Format All \/ Selection\|Paste as IN List\|Expand \* to Columns\|Editor Settings…$/);
    await app.press("Escape");
  });
  it("switch an option on and off", async () => {
    const toggle = async (): Promise<unknown> => {
      await app.click("View");
      await app.see("document.querySelector('[role=menuitemcheckbox]') !== null");
      const on = await app.evaluate("[...document.querySelectorAll('[role=menuitemcheckbox]')].find((e) => e.innerText.startsWith('Word Wrap')).getAttribute('aria-checked')");
      await app.click("Word Wrap");
      await app.see("document.querySelector('[role=menu]') === null");
      return on;
    };
    const first = await toggle();
    expect(await toggle()).not.toBe(first);
  });
});

describe("with no mouse", () => {
  it("runs a query, reads the results, sorts them and exports them", async () => {
    await app.type("select * from rows_3");
    await app.evaluate("window.said = []; new MutationObserver(() => { const t = document.querySelector('.run-announcement').innerText.trim(); if (window.said.at(-1) !== t) window.said.push(t); }).observe(document.querySelector('.run-announcement'), { subtree: true, childList: true, characterData: true });");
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

  it("goes round all areas with F6 and back with Shift+F6", async () => {
    await app.evaluate("document.querySelector('.monaco-editor :is(textarea, .native-edit-context)').focus()");
    for (const name of ["results", "status", "panel", "commands", "editor"]) {
      await app.press("F6");
      await app.see(region(name));
    }
    for (const name of ["commands", "panel", "status", "results", "editor"]) {
      await app.press("F6", "shift");
      await app.see(region(name));
    }
    // Tab still types in the editor.
    await app.press("Tab");
    expect(await app.evaluate(IN_EDITOR)).toBe(true);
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

  // Only to the question: "Delete all" would also delete the real passwords of the person who runs the tests.
  it("asks before it deletes all environments, and Escape deletes nothing", async () => {
    await app.click("Settings");
    await app.click("Environments", ".main");
    await app.see("document.querySelector('.env-delete-all') !== null");
    await app.evaluate("document.querySelector('.env-delete-all').focus()");
    await app.press("Enter");
    await app.see("document.activeElement?.innerText === 'Cancel'");
    expect(await app.text("[role=alertdialog]")).toContain("the passwords that other copies of SQL Sight saved");
    await expectToBlockThePage("Delete all environments and passwords?");
    await app.see("document.activeElement?.innerText.startsWith('Delete all environments') === true");
    expect(await app.text(".env-list")).toContain("Fake Prod");
    await app.click("Code");
    await app.see(IN_EDITOR + " || document.querySelector('.monaco-editor') !== null");
  });

  it("opens the row view, which also blocks the page", async () => {
    await app.type("select * from rows_2");
    await app.press("F5");
    await app.seeText(".results-head", "2 rows");
    await app.press("F6");
    await app.see(region("results"));
    await app.click("Single-row view");
    await app.press("ArrowDown");
    await expectToBlockThePage("Row 2 of 2");
    await app.see(region("results"));
  });
});
