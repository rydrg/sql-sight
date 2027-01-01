import { afterAll, beforeAll, describe, it } from "vitest";
import { AppFolders, RunningApp } from "./helpers/app";

let folders: AppFolders;
let app: RunningApp;

beforeAll(async () => {
  folders = new AppFolders();
  app = await RunningApp.start(folders);
});
afterAll(async () => {
  await app.stop();
  folders.remove();
});

const preference = (name: string): string => `(async () => (await sqlsight.getPreferences({})).value[${JSON.stringify(name)}])()`;

describe("the Tab key", () => {
  it.each([["tab", "\t"], ["spaces2", "  "], ["spaces3", "   "], ["spaces4", "    "]])("with %s types the right characters, in a tab that is already open", async (choice, typed) => {
    // Text with an indent of its own. It is read again after Settings, and must not change what Tab types.
    await app.click("Code", ".rail");
    await app.type("select");
    await app.insert(" a,\n      b,\n      c");
    await app.see("document.querySelectorAll('.view-line').length === 3");
    await app.click("Settings", ".rail");
    await app.click("Editor", ".settings-nav");
    await app.evaluate(`(() => {
      const field = document.getElementById("editor-tab-key");
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(field, ${JSON.stringify(choice)});
      field.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await app.click("Save", ".settings-footer");
    await app.see(`${preference("tabKey")}.then((v) => v === "${choice}")`);
    await app.click("Code", ".rail");
    await app.type("x");
    await app.press("Home");
    await app.press("Tab");
    // The saved text shows the real characters. The page draws a tab as spaces.
    await app.see(`(async () => { const s = await sqlsight.getSession({}); const id = s.value?.activeTabId; const a = await sqlsight.readAutosave({ docId: id, kind: "untitled" }); return a.ok && a.value.text === ${JSON.stringify(typed + "x")}; })()`);
  });
});
