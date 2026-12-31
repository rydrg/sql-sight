import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppFolders, RunningApp, sleep } from "./helpers/app";

let folders: AppFolders;
let app: RunningApp;
let path: string;

const QUESTION = "[aria-modal=true] h2";
const NO_DIALOG = "document.querySelector('[aria-modal=true]') === null";
const exit = async (): Promise<void> => {
  await app.click("File", ".menubar");
  await app.click("Exit", "[role=menu]");
};

// Every test starts with one opened file that has changes.
beforeEach(async () => {
  folders = new AppFolders();
  path = join(folders.files, "workers.sql");
  writeFileSync(path, "select 1 from dual");
  folders.openAtStart(path);
  app = await RunningApp.start(folders);
  await app.type("select 2 from dual");
});
afterEach(async () => {
  await app.stop();
  folders.remove();
});

describe("closing the app when an opened file has changes", () => {
  it("asks, and saves the file with Enter", async () => {
    await exit();
    await app.seeText(QUESTION, "Save workers.sql before you exit?");
    await app.see("document.activeElement?.innerText === 'Save'");
    await app.press("Enter");
    expect(await app.ended()).toBe("ended");
    expect(readFileSync(path, "utf8")).toBe("select 2 from dual");
  });
  it("can exit without saving: the file stays as it was, and the changes come back", async () => {
    expect(await app.closeAndAnswer("Exit without saving")).toBe("ended");
    expect(readFileSync(path, "utf8")).toBe("select 1 from dual");
    app = await RunningApp.start(folders);
    await app.seeEditorText("select 2 from dual");
  });
  it("waits longer than the safety timer, stays open on Cancel, and asks again the next time", async () => {
    await app.inMain("globalThis.asked = 0; electron.dialog.showMessageBox = async () => { globalThis.asked += 1; return { response: 0 }; };");
    await exit();
    await app.seeText(QUESTION, "before you exit?");
    await sleep(3500);
    // A second click on X must not close the window or open a second question.
    expect(await app.closeWindow(500)).toBe("open");
    expect(await app.inMain("return globalThis.asked;")).toBe(0);
    await app.press("Escape");
    await app.see(NO_DIALOG);
    expect(await app.ended(500)).toBe("open");
    await app.seeEditorText("select 2 from dual");
    await exit();
    await app.seeText(QUESTION, "before you exit?");
  });
  it("stays open when the file cannot be saved", async () => {
    rmSync(path);
    mkdirSync(path);
    await exit();
    await app.click("Save", "[aria-modal=true]");
    // The file is gone or in the way, so the app asks or reports. It must not close.
    expect(await app.ended(1500)).toBe("open");
    await app.seeEditorText("select 2 from dual");
  });
  it("has the changes on the disk while the question is open", async () => {
    await exit();
    await app.seeText(QUESTION, "before you exit?");
    // The program ends here, as in a power failure.
    await app.stop();
    app = await RunningApp.start(folders);
    await app.seeEditorText("select 2 from dual");
  });
  it("asks nothing when only an Untitled tab has text", async () => {
    await app.press("s", "ctrl");
    await app.see("document.querySelector('.tabstrip .dirty-dot') === null");
    await app.press("n", "ctrl");
    await app.type("select 3 from dual");
    await exit();
    expect(await app.ended()).toBe("ended");
    app = await RunningApp.start(folders);
    await app.seeEditorText("select 3 from dual");
  });
});
