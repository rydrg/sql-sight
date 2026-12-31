import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
const chooseTheme = (id: string): Promise<unknown> =>
  app.evaluate(`(() => {
    const field = document.querySelector('[aria-describedby="theme-note"]');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(field, ${JSON.stringify(id)});
    field.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);

describe("Settings", () => {
  it("opens from the File menu, and has the Windows theme in the Theme list", async () => {
    await app.click("File", ".menubar");
    await app.click("Settings", "[role=menu]");
    await app.seeText(".settings h1", "General Settings");
    await chooseTheme("@system");
    await app.click("Save", ".settings-footer");
    await app.see(preference("followSystemTheme"));
    await chooseTheme("dark");
    await app.click("Save", ".settings-footer");
    await app.see(`${preference("followSystemTheme")}.then((v) => v === false)`);
    await app.see(`${preference("theme")}.then((v) => v === "dark")`);
  });
  it("shows the paths in boxes of one width, which the arrow keys change", async () => {
    await app.click("Data and Diagnostics", ".settings-nav");
    const widths = "[...new Set([...document.querySelectorAll('.path-box')].map((e) => Math.round(e.offsetWidth)))]";
    await app.see(`document.querySelectorAll('.path-box').length === 6 && ${widths}.length === 1`);
    const before = Number(await app.evaluate(`${widths}[0]`));
    await app.evaluate("document.querySelector('.storage .resizer').focus()");
    await app.press("ArrowLeft");
    await app.press("ArrowLeft");
    await app.see(`${widths}.length === 1 && ${widths}[0] === ${String(before - 32)}`);
    expect(await app.evaluate("[...document.querySelectorAll('.path-box')].every((e) => e.scrollWidth <= e.clientWidth)")).toBe(true);
  });
  it("saves the switch of the diagnostic log on its own page", async () => {
    await app.evaluate("document.querySelector('.settings .check input').click()");
    await app.click("Save", ".settings-footer");
    await app.see(`${preference("diagnosticsEnabled")}.then((v) => v === false)`);
    // The other pages keep their values.
    expect(await app.evaluate(preference("theme"))).toBe("dark");
  });
});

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

describe("the menus", () => {
  it("are in the order File, Edit, View, Query, Help", async () => {
    expect(await app.evaluate("[...document.querySelectorAll('.menubar .menu-button')].map((e) => e.innerText).join()")).toBe("File,Edit,View,Query,Help");
  });
  it("Help lists the guides first, then a line and the other commands", async () => {
    await app.click("Help", ".menubar");
    await app.see("document.querySelector('[role=menu]') !== null");
    expect(await app.evaluate("[...document.querySelectorAll('[role=menu] [role=menuitem], [role=menu] .fui-MenuDivider')].map((e) => e.innerText.trim() || '-').join('|')")).toBe("User Guide|BI Publisher Setup|-|Keyboard Shortcuts…|About…");
    await app.press("Escape");
    await app.see("document.querySelector('[role=menu]') === null");
  });
  it.each([["User Guide", "user-guide.md"], ["BI Publisher Setup", "bi-publisher-setup.md"]])("Help > %s opens the guide in the browser", async (command, file) => {
    // Takes the place of the real call, so that no browser opens during the test.
    const replaced = await app.inMain("globalThis.opened = []; const fake = async (url) => { globalThis.opened.push(url); }; electron.shell.openExternal = fake; return electron.shell.openExternal === fake;");
    expect(replaced).toBe(true);
    await app.click("Help", ".menubar");
    await app.click(command, "[role=menu]");
    await app.see("document.querySelector('[role=menu]') === null");
    await expect.poll(() => app.inMain("return globalThis.opened.join();")).toBe(`https://github.com/rydrg/sql-sight/blob/main/docs/${file}`);
  });
  it("Query opens Tables and Views", async () => {
    await app.click("Query", ".menubar");
    await app.click("Browse Tables / Views…", "[role=menu]");
    await app.seeText(".tables-view h1", "Tables and Views");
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
  it("Exit saves the text and closes the app", async () => {
    await app.type("select keep_me from dual");
    await app.click("File", ".menubar");
    await app.click("Exit", "[role=menu]");
    expect(await app.ended()).toBe("ended");
    app = await RunningApp.start(folders);
    await app.seeEditorText("select keep_me from dual");
  });
});
