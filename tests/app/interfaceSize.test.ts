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
  await app.chooseEnvironment("Fake Prod");
  await app.type("select * from rows_30 wide");
  await app.press("F5");
  await app.seeText(".results-head", "30 rows");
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

/** The controls that a person cannot get to: outside the window after scrolling to them, or below something else. */
async function outOfReach(within = "body"): Promise<readonly string[]> {
  // A message ("saved") lies over the page for a few seconds. It is not a part of the layout.
  await app.evaluate("document.getElementById('no-toasts') ?? document.head.insertAdjacentHTML('beforeend', '<style id=no-toasts>[data-toaster-position], .fui-Toaster, .fui-Toast { display: none !important }</style>')");
  await sleep(400);
  return JSON.parse(String(await app.evaluate(`(() => {
    const lost = [];
    for (const e of document.querySelectorAll(${JSON.stringify(`:is(${within}) :is(button, input, select, a[href], [role=menuitem], [role=menuitemcheckbox])`)})) {
      if (!e.checkVisibility() || e.getAttribute("aria-hidden") === "true" || e.closest(".monaco-editor, [data-tabster-dummy], .visually-hidden") !== null) continue;
      e.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      const r = e.getBoundingClientRect();
      if (r.width === 0) continue;
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const top = document.elementFromPoint(x, y);
      const label = e.closest("label") ?? e;
      if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1 || top === null || !(label.contains(top) || top.contains(e))) lost.push((e.innerText || e.getAttribute("aria-label") || e.id || e.className).slice(0, 40) + " " + [r.left, r.top, r.right, r.bottom].map(Math.round) + " under " + (top?.className?.toString?.().slice(0, 40) ?? "nothing"));
    }
    return JSON.stringify(lost);
  })()`))) as readonly string[];
}
const setSize = async (size: string): Promise<void> => {
  await app.click("Settings", ".rail");
  await app.click("General", ".settings-nav");
  await app.evaluate(`(() => {
    const field = document.querySelector('[aria-describedby="interface-size-note"]');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(field, ${JSON.stringify(size)});
    field.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await app.click("Save", ".settings-footer");
};

describe("the interface at 200%", () => {
  it("makes the page two times as large, and makes room", async () => {
    expect(await app.evaluate("document.querySelector('.panel') !== null")).toBe(true);
    const width = Number(await app.evaluate("innerWidth"));
    await setSize("200");
    await app.see(`innerWidth === ${String(Math.round(width / 2))}`);
    await app.click("Code", ".rail");
    await app.see("document.querySelector('.panel') === null && !document.querySelector('.topbar-path').checkVisibility()");
  });
  it("finds a control that is out of reach, so this test can fail", async () => {
    await app.evaluate("document.querySelector('.main').insertAdjacentHTML('beforeend', '<button id=planted style=\"position:fixed;left:2000px\">Lost</button>')");
    try {
      await until("the planted button in the list", async () => (await outOfReach()).some((found) => found.startsWith("Lost")));
      expect(await outOfReach()).toEqual([expect.stringMatching(/^Lost/)]);
    } finally {
      // Also after a failure, so the next tests do not find it.
      await app.evaluate("document.getElementById('planted').remove()");
    }
  });
  it("keeps all commands in reach in the Code view, with results, history, the panel and the search card", async () => {
    expect(await outOfReach()).toEqual([]);
    await app.click("History", ".results-tabs");
    expect(await outOfReach()).toEqual([]);
    await app.click("Results", ".results-tabs");
    await app.click("Show the panel");
    expect(await outOfReach()).toEqual([]);
    await app.click("Hide the panel");
    await app.press("h", "ctrl");
    await app.see("document.querySelector('.search-card') !== null");
    expect(await outOfReach(".search-card")).toEqual([]);
    await app.press("Escape");
  });
  it.each(["File", "Edit", "View", "Query"])("shows all of the %s menu", async (menu) => {
    await app.click(menu, ".menubar");
    await app.see("document.querySelector('[role=menu]') !== null");
    expect(await outOfReach("[role=menu]")).toEqual([]);
    await app.press("Escape");
    await app.see("document.querySelector('[role=menu]') === null");
  });
  it("has the other toolbar commands in the More menus", async () => {
    for (const [name, commands] of [["More query commands", ["Format", "Paste as IN List", "Expand *"]], ["More tools", ["Zoom In", "Zoom Out", "Word Wrap", "Show Whitespace", "Indent Guides", "Line Numbers"]]] as const) {
      await app.evaluate(`document.querySelector('[aria-label="${name}"]').click()`);
      await app.see("document.querySelector('[role=menu]') !== null");
      const items = await app.evaluate("[...document.querySelectorAll('[role^=menuitem]')].map((e) => e.innerText.split('\\n')[0]).join('|')");
      expect(items).toBe(commands.join("|"));
      expect(await outOfReach("[role=menu]")).toEqual([]);
      await app.press("Escape");
      await app.see("document.querySelector('[role=menu]') === null");
    }
  });
  it.each(["General", "Environments", "Data and Diagnostics", "Editor", "Ask AI"])("keeps all of Settings, %s in reach", async (section) => {
    await app.click("Settings", ".rail");
    await app.click(section, ".settings-nav");
    expect(await outOfReach()).toEqual([]);
  });
  it("keeps all of Tables and Views in reach", async () => {
    await app.click("Tables and Views", ".rail");
    expect(await outOfReach()).toEqual([]);
    await app.click("Update Names", ".subtabs");
    expect(await outOfReach()).toEqual([]);
  });
  it.each([110, 125, 150, 175])("keeps all in reach at %i percent too", async (size) => {
    await setSize(String(size));
    await app.see(`Math.abs(innerWidth - ${String(Math.round(128_000 / size))}) <= 1`);
    expect(await outOfReach()).toEqual([]);
    await app.click("Code", ".rail");
    expect(await outOfReach()).toEqual([]);
  });
  it("stays after a reload, and 100% brings the side panel back", async () => {
    await setSize("200");
    await app.see("innerWidth === 640");
    const width = 640;
    await app.reload();
    await app.see(`innerWidth === ${String(width)}`);
    await setSize("100");
    await app.see(`innerWidth === ${String(width * 2)}`);
    await app.click("Code", ".rail");
    await app.see("document.querySelector('.panel') !== null");
  });
});
