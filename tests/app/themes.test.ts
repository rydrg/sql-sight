import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppFolders, RunningApp } from "./helpers/app";

let folders: AppFolders;
let app: RunningApp;

beforeAll(async () => {
  folders = new AppFolders();
  mkdirSync(join(folders.data, "config", "themes"), { recursive: true });
  app = await RunningApp.start(folders);
});
afterAll(async () => {
  await app.stop();
  folders.remove();
});

const choose = (id: string): Promise<unknown> => app.evaluate(`document.querySelector('input[name="theme"][value=${JSON.stringify(id)}]').click()`);
const openSettings = async (): Promise<void> => {
  await app.click("File", ".menubar");
  await app.click("Settings", "[role=menu]");
  await app.seeText(".settings h1", "General Settings");
};
const accentIs = (color: string): string => `getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() === ${JSON.stringify(color)}`;
const writeTheme = (accent: string): void => {
  writeFileSync(join(folders.data, "config", "themes", "mine.json"), JSON.stringify({ schemaVersion: 2, id: "mine", name: "Mine", extends: "dark", colors: { accent } }));
};

describe("themes in the running app", () => {
  it("System follows Windows while the app is open", async () => {
    for (const look of ["dark", "light", "dark"]) {
      await app.inMain(`electron.nativeTheme.themeSource = ${JSON.stringify(look)};`);
      await app.see(`document.documentElement.dataset.base === ${JSON.stringify(look)}`);
    }
    await app.inMain("electron.nativeTheme.themeSource = 'light';");
    await app.see("document.documentElement.dataset.base === 'light'");
  });
  it("shows a chosen theme at once, and puts the saved one back when it is not saved", async () => {
    await openSettings();
    await choose("sodium");
    await app.see(accentIs("#FFB347"));
    await app.click("Code");
    await app.see(accentIs("#0F6CBD"));
    expect(await app.evaluate("(async () => (await sqlsight.getPreferences({})).value.theme)()")).toBe("light");
  });
  it("redraws the app when the file of the chosen theme changes", async () => {
    writeTheme("#7AA2F7");
    await openSettings();
    await app.see(`document.querySelector('input[name="theme"][value="mine"]') !== null`);
    await choose("mine");
    await app.see(accentIs("#7AA2F7"));
    writeTheme("#FF9E64");
    await app.see(accentIs("#FF9E64"));
    await app.click("Save", ".settings-footer");
    await app.see(`(async () => { const p = (await sqlsight.getPreferences({})).value; return p.theme === "mine" && !p.followSystemTheme; })()`);
  });
  it("keeps a custom theme after a restart", async () => {
    await app.stop();
    app = await RunningApp.start(folders);
    await app.see(accentIs("#FF9E64"));
    await app.see("document.documentElement.dataset.base === 'dark'");
  });
});
