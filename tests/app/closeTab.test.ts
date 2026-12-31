import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppFolders, RunningApp, sleep } from "./helpers/app";

let folders: AppFolders;
let app: RunningApp;

const TITLES = "[...document.querySelectorAll('.tabstrip [role=tab]')].map((t) => t.innerText.trim().split('\\n')[0]).join()";
const NO_DIALOG = "document.querySelector('[aria-modal=true]') === null";
/** What the Save As window answers, one for each time it opens. Null is Cancel. */
const answerSaveAs = (...paths: readonly (string | null)[]): Promise<unknown> =>
  app.inMain(`globalThis.answers = ${JSON.stringify(paths)}; globalThis.offered = []; electron.dialog.showSaveDialog = async (...args) => { globalThis.offered.push(args.at(-1).defaultPath); const filePath = globalThis.answers.shift() ?? null; return filePath === null ? { canceled: true } : { canceled: false, filePath }; };`);
const offered = async (): Promise<string> => String(await app.inMain("return globalThis.offered.join();"));
const closeTab = async (title: string): Promise<void> => {
  await app.press("w", "ctrl");
  await app.seeText("[aria-modal=true] h2", title);
};

beforeAll(async () => {
  folders = new AppFolders();
  app = await RunningApp.start(folders);
});
afterAll(async () => {
  await app.stop();
  folders.remove();
});
// Every test starts with one empty tab.
beforeEach(async () => {
  await app.press("w", "shiftCtrl");
  await sleep(150);
  if ((await app.evaluate(NO_DIALOG)) !== true) await app.click("Don't save", "[aria-modal=true]");
  await app.see(`${NO_DIALOG} && document.querySelectorAll('.tabstrip [role=tab]').length === 1`);
  await app.seeEditorText("");
});

describe("closing a tab with changes", () => {
  it("saves an Untitled tab with Enter, then closes it", async () => {
    const path = join(folders.files, "new.sql");
    await answerSaveAs(path);
    await app.type("select 1 from dual");
    await closeTab("before you close it?");
    await app.see("document.activeElement?.innerText === 'Save'");
    await app.press("Enter");
    await app.seeEditorText("");
    expect(readFileSync(path, "utf8")).toBe("select 1 from dual");
    expect(await offered()).toMatch(/^Untitled-\d+\.sql$/);
    expect(await app.evaluate(TITLES)).not.toContain("new.sql");
  });

  it("keeps the tab when Save As is cancelled", async () => {
    await answerSaveAs(null);
    await app.type("not saved yet");
    await closeTab("before you close it?");
    await app.click("Save", "[aria-modal=true]");
    await app.see(NO_DIALOG);
    await sleep(300);
    await app.seeEditorText("not saved yet");
  });

  it("closes without saving, and Cancel does nothing", async () => {
    await answerSaveAs();
    await app.type("throw away");
    await closeTab("before you close it?");
    await app.click("Cancel", "[aria-modal=true]");
    await app.see(NO_DIALOG);
    await app.seeEditorText("throw away");
    await closeTab("before you close it?");
    await app.click("Don't save", "[aria-modal=true]");
    await app.seeEditorText("");
    expect(await offered()).toBe("");
  });

  it("asks before it replaces a file that another program changed", async () => {
    const path = join(folders.files, "shared.sql");
    await answerSaveAs(path);
    await app.type("first");
    await app.press("s", "ctrl");
    await app.see(`${TITLES}.includes("shared.sql")`);
    await app.type("mine");
    writeFileSync(path, "changed by another program");
    await closeTab("Save shared.sql before you close it?");
    await app.click("Save", "[aria-modal=true]");
    await app.seeText("[aria-modal=true] h2", "Replace the file on disk?");
    await app.click("Cancel", "[aria-modal=true]");
    await app.see(NO_DIALOG);
    await sleep(300);
    await app.seeEditorText("mine");
    expect(readFileSync(path, "utf8")).toBe("changed by another program");
    await closeTab("Save shared.sql before you close it?");
    await app.click("Save", "[aria-modal=true]");
    await app.seeText("[aria-modal=true] h2", "Replace the file on disk?");
    await app.click("Replace the file", "[aria-modal=true]");
    await app.seeEditorText("");
    expect(readFileSync(path, "utf8")).toBe("mine");
  });

  it("keeps the tab, with a message, when the file cannot be written", async () => {
    const folder = join(folders.files, "folder.sql");
    mkdirSync(folder);
    await answerSaveAs(folder);
    await app.type("cannot be written");
    await closeTab("before you close it?");
    await app.click("Save", "[aria-modal=true]");
    await app.seeText(".notices", "Untitled");
    await app.seeEditorText("cannot be written");
  });
});

describe("closing all tabs", () => {
  it("saves every tab, and closes none when one save is cancelled", async () => {
    const [one, two] = [join(folders.files, "one.sql"), join(folders.files, "two.sql")];
    await app.type("text one");
    await app.press("n", "ctrl");
    await app.seeEditorText("");
    await app.type("text two");
    await answerSaveAs(one, null);
    await app.press("w", "shiftCtrl");
    await app.seeText("[aria-modal=true] h2", "before you close all tabs?");
    await app.click("Save all", "[aria-modal=true]");
    await app.see(`${NO_DIALOG} && ${TITLES}.includes("one.sql")`);
    await sleep(300);
    expect(await app.evaluate("document.querySelectorAll('.tabstrip [role=tab]').length")).toBe(2);
    await app.seeEditorText("text two");
    await answerSaveAs(two);
    await app.press("w", "shiftCtrl");
    await app.click("Save all", "[aria-modal=true]");
    await app.see("document.querySelectorAll('.tabstrip [role=tab]').length === 1");
    await app.seeEditorText("");
    expect([readFileSync(one, "utf8"), readFileSync(two, "utf8")]).toEqual(["text one", "text two"]);
  });
});
