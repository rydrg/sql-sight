import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppFolders, RunningApp, sleep } from "./helpers/app";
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
    const saved = (): Promise<unknown> => app.evaluate("(async () => (await sqlsight.getPreferences({})).value.wordWrap)()");
    const toggle = async (): Promise<unknown> => {
      const before = await saved();
      await app.click("View");
      await app.see("document.querySelector('[role=menuitemcheckbox]') !== null");
      const on = await app.evaluate("[...document.querySelectorAll('[role=menuitemcheckbox]')].find((e) => e.innerText.startsWith('Word Wrap')).getAttribute('aria-checked')");
      await app.click("Word Wrap");
      await app.see("document.querySelector('[role=menu]') === null");
      // The menu closes before the option is saved, and the next menu shows what is saved.
      await expect.poll(saved).toBe(before !== true);
      return on;
    };
    const first = await toggle();
    expect(await toggle()).not.toBe(first);
  });
});

describe("with no mouse", () => {
  it("goes round all areas with F6 and back with Shift+F6", async () => {
    await app.type("select * from rows_3");
    await app.press("F5");
    await app.seeText(".results-head", "3 rows");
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
