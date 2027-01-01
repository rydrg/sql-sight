import axe from "axe-core";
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
  await app.chooseEnvironment("Fake Prod");
  await app.evaluate(`${axe.source}; true`);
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

/** The rules that the page breaks, each with the first element. Monaco's own parts are not ours to change. */
async function problems(): Promise<unknown> {
  // An animation that is not finished has weak colors for a moment.
  await sleep(400);
  await app.see("document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity)");
  return JSON.parse(
    String(
      await app.evaluate(`axe.run({ exclude: [[".monaco-editor"], ["[data-tabster-dummy]"]] }, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"] })
        .then((r) => JSON.stringify(r.violations.map((v) => v.id + ": " + v.nodes.length + "x " + v.nodes[0].html.slice(0, 160) + " " + (v.nodes[0].any[0]?.message ?? ""))))`),
    ),
  );
}

describe("axe finds no problem", () => {
  it("but does find one that is put in", async () => {
    await app.evaluate("document.querySelector('.main').insertAdjacentHTML('beforeend', '<button id=planted></button>')");
    expect(await problems()).toEqual([expect.stringMatching(/^button-name: 1x/)]);
    await app.evaluate("document.getElementById('planted').remove()");
  });
  it("in the editor view, with results and with history", async () => {
    expect(await problems()).toEqual([]);
    await app.type("select * from rows_30 wide");
    await app.press("F5");
    await app.seeText(".results-head", "30 rows");
    expect(await problems()).toEqual([]);
    await app.click("History", ".results-tabs");
    await app.seeText(".history-panel", "rows_30");
    expect(await problems()).toEqual([]);
  });
  it.each(["General", "Environments", "Data and Diagnostics", "Editor", "Ask AI"])("in Settings, %s", async (section) => {
    await app.click("Settings", ".rail");
    await app.click(section, ".settings-nav");
    expect(await problems()).toEqual([]);
  });
  it("in Tables and Views", async () => {
    await app.click("Tables and Views", ".rail");
    expect(await problems()).toEqual([]);
    await app.click("Update Names", ".subtabs");
    expect(await problems()).toEqual([]);
  });
  it.each(["light", "dark", "argon", "bromine", "iodine", "krypton", "sodium", "high-contrast"])("in the %s theme", async (theme) => {
    await app.evaluate(`(async () => { const p = await sqlsight.getPreferences({}); await sqlsight.savePreferences({ preferences: { ...p.value, theme: ${JSON.stringify(theme)}, followSystemTheme: false } }); })()`);
    await app.reload();
    const base = theme === "krypton" || theme === "sodium" || theme === "dark" ? "dark" : theme === "high-contrast" ? theme : "light";
    await app.see(`document.documentElement.dataset.base === ${JSON.stringify(base)}`);
    // The tab is on Prod: its edge is the Prod red, whatever the theme.
    await app.see("(() => { const bar = document.querySelector('.toolbar.prod'); const probe = document.createElement('i'); probe.style.color = 'var(--prod)'; document.body.append(probe); const red = getComputedStyle(probe).color; probe.remove(); return bar !== null && getComputedStyle(bar).borderTopColor === red && red !== 'rgb(255, 255, 255)'; })()");
    await app.evaluate(`${axe.source}; true`);
    expect(await problems()).toEqual([]);
    await app.press("h", "ctrl");
    await app.insert("select");
    await app.see("document.querySelector('.search-badge') !== null");
    expect(await problems()).toEqual([]);
    await app.press("Escape");
    await app.click("Settings", ".rail");
    expect(await problems()).toEqual([]);
  });
});
