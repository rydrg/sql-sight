import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
  app.evaluate(`document.querySelector('input[name="theme"][value=${JSON.stringify(id)}]').click()`);

/** Save a theme and wait for it. It must differ from the saved one: otherwise the wait ends before the save does. */
const saveTheme = async (id: string): Promise<void> => {
  await chooseTheme(id);
  await app.click("Save", ".settings-footer");
  await app.see(id === "@system" ? preference("followSystemTheme") : `(async () => !(await ${preference("followSystemTheme")}) && (await ${preference("theme")}) === ${JSON.stringify(id)})()`);
};

describe("Settings", () => {
  it("opens from the File menu, and has the Windows theme among the themes", async () => {
    await app.click("File", ".menubar");
    await app.click("Settings", "[role=menu]");
    await app.seeText(".settings h1", "General Settings");
    // System is saved from the start, so another theme goes first.
    await saveTheme("dark");
    await saveTheme("@system");
    await saveTheme("dark");
  });
  it("deletes a custom theme from its right-click menu, after a question", async () => {
    const file = join(folders.data, "config", "themes", "mine.json");
    writeFileSync(file, JSON.stringify({ schemaVersion: 2, id: "mine", name: "Mine", extends: "dark" }));
    await app.seeText(".theme-grid + .theme-grid, .settings-page", "Mine");
    await app.evaluate(`document.querySelector('input[name="theme"][value="mine"]').closest("label").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 300, clientY: 300 }))`);
    await app.click("Delete…", "[role=menu]");
    expect(existsSync(file)).toBe(true);
    await app.click("Delete", "[role=alertdialog]");
    await app.see(`document.querySelector('input[name="theme"][value="mine"]') === null`);
    expect(existsSync(file)).toBe(false);
  });
  it("goes back to System when the chosen custom theme is deleted with the Delete key", async () => {
    const file = join(folders.data, "config", "themes", "mine.json");
    const card = "document.querySelector('input[name=\"theme\"][value=\"mine\"]')";
    writeFileSync(file, JSON.stringify({ schemaVersion: 2, id: "mine", name: "Mine", extends: "dark" }));
    await app.see(`${card} !== null`);
    await saveTheme("mine");
    await app.evaluate(`${card}.focus()`);
    await app.press("Delete");
    await app.click("Keep it", "[role=alertdialog]");
    await app.see("document.querySelector('[role=alertdialog]') === null");
    expect(existsSync(file)).toBe(true);
    await app.evaluate(`${card}.focus()`);
    await app.press("Delete");
    await app.click("Delete", "[role=alertdialog]");
    await app.see(preference("followSystemTheme"));
    await app.see(`${card} === null && document.querySelector('input[name="theme"][value="@system"]').checked`);
    expect(existsSync(file)).toBe(false);
    // The tests after this one expect Dark.
    await saveTheme("dark");
  });
  it("lists a theme file with a mistake, until the file is right", async () => {
    const file = join(folders.data, "config", "themes", "wrong.json");
    const text = (accent: string): string => JSON.stringify({ schemaVersion: 2, id: "wrong", name: "Wrong", extends: "dark", colors: { accent } });
    writeFileSync(file, text("red"));
    await app.seeText(".theme-rejected", "wrong.json: \"colors\" accent must be a color");
    writeFileSync(file, text("#4DA6FF"));
    await app.see("document.querySelector('.theme-rejected') === null && document.querySelector('input[name=\"theme\"][value=\"wrong\"]') !== null");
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
});
