import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppFolders, RunningApp, sleep, until } from "./helpers/app";

let folders: AppFolders;
let app: RunningApp;

beforeEach(() => {
  folders = new AppFolders();
});
afterEach(async () => {
  await app.stop();
  folders.remove();
});

describe("text that is not saved to a file", () => {
  it("is back after typing and closing at once", async () => {
    app = await RunningApp.start(folders);
    await app.type("select last_words from dual");
    expect(await app.closeWindow()).toBe("ended");
    app = await RunningApp.start(folders);
    await app.seeEditorText("select last_words from dual");
  });

  it("is kept, with a warning, when the file changed while the app was closed", async () => {
    const path = join(folders.files, "a.sql");
    writeFileSync(path, "select 1 from dual");
    folders.openAtStart(path);
    app = await RunningApp.start(folders);
    await app.type("my edits");
    expect(await app.closeAndAnswer("Exit without saving")).toBe("ended");
    writeFileSync(path, "changed by another program");
    app = await RunningApp.start(folders);
    await app.seeEditorText("my edits");
    await app.seeText(".file-banner", "different from this tab");
    expect(readFileSync(path, "utf8")).toBe("changed by another program");
  });

  it("stays kept after Keep my version, also at the next start", async () => {
    const path = join(folders.files, "a.sql");
    writeFileSync(path, "select 1 from dual");
    folders.openAtStart(path);
    app = await RunningApp.start(folders);
    await app.type("my edits");
    writeFileSync(path, "changed by another program");
    // What Windows does when the person comes back to the window.
    const comeBack = "window.dispatchEvent(new Event('focus'))";
    await app.evaluate(comeBack);
    await app.seeText(".file-banner", "different from this tab");
    await app.click("Keep my version", ".file-banner");
    await app.see("document.querySelector('.file-banner') === null");
    await app.evaluate(comeBack);
    await sleep(1500);
    expect(await app.text(".file-banner")).toBe("");
    expect(await app.closeAndAnswer("Exit without saving")).toBe("ended");
    app = await RunningApp.start(folders);
    await app.seeEditorText("my edits");
    expect(await app.text(".file-banner")).toBe("");
    // Only a new change asks again.
    writeFileSync(path, "changed by another program again");
    await app.evaluate(comeBack);
    await app.seeText(".file-banner", "different from this tab");
    await app.click("Keep my version", ".file-banner");
    await app.see("document.querySelector('.file-banner') === null");
    await app.press("s", "ctrl");
    await until("the saved file", () => readFileSync(path, "utf8") === "my edits");
  });

  it("is offered again when the list of tabs is damaged", async () => {
    app = await RunningApp.start(folders);
    await app.type("select kept from dual");
    expect(await app.closeWindow()).toBe("ended");
    for (const name of ["session.json", ...[1, 2, 3, 4, 5].map((n) => `session.json.bak${String(n)}`)]) writeFileSync(join(folders.data, name), "{damaged");
    app = await RunningApp.start(folders);
    await app.seeText(".notices", "The saved session could not be read.");
    await app.click("Open the text", ".notices");
    await app.seeEditorText("select kept from dual");
  });

  it("holds the window open when it cannot be saved, until the person decides", async () => {
    // A file where the autosave folder has to be: nothing can be written there.
    mkdirSync(join(folders.data, "autosave"));
    writeFileSync(join(folders.data, "autosave", "untitled"), "in the way");
    app = await RunningApp.start(folders);
    await app.inMain("globalThis.asked = 0; globalThis.answer = 0; electron.dialog.showMessageBox = async () => { globalThis.asked += 1; return { response: globalThis.answer }; };");
    await app.type("cannot be saved");
    expect(await app.closeWindow(1500)).toBe("open");
    expect(await app.inMain("return globalThis.asked;")).toBe(1);
    await app.seeEditorText("cannot be saved");
    await app.inMain("globalThis.answer = 1;");
    expect(await app.closeWindow()).toBe("ended");
  });
});

describe("a file that cannot be saved", () => {
  it("shows a message in every view until the person closes it", async () => {
    const path = join(folders.files, "a.sql");
    writeFileSync(path, "select 1 from dual");
    folders.openAtStart(path);
    app = await RunningApp.start(folders);
    await app.type("new text");
    // A folder with the name of the temporary file makes the save fail.
    mkdirSync(`${path}.sqlsight-tmp`);
    await app.press("s", "ctrl");
    await app.seeText(".notices", "The file could not be saved.");
    await app.click("Settings");
    // Longer than the 6 seconds that a status message stays.
    await sleep(6500);
    expect(await app.text(".notices")).toContain("a.sql: The file could not be saved.");
    await app.click("Close", ".notices");
    await app.see("document.querySelector('.notices') === null");
    expect(readFileSync(path, "utf8")).toBe("select 1 from dual");
    rmSync(`${path}.sqlsight-tmp`, { recursive: true, force: true });
  });
});
