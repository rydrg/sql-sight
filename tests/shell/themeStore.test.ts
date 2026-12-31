import { describe, expect, it } from "vitest";
import { BUILT_IN_THEMES } from "../../src/core/themes/theme";
import { parseThemeText } from "../../src/core/themes/themeFile";
import { createThemeStore } from "../../src/shell/themeStore";
import { MemoryFs } from "../helpers/memoryFs";

const DIR = "C:\\data";
const dark = BUILT_IN_THEMES[2] as (typeof BUILT_IN_THEMES)[number];
const mine = { ...dark, id: "mine", name: "Mine", brandAccent: "#123456" };

async function withFiles(files: Record<string, string>) {
  const fs = new MemoryFs();
  const store = createThemeStore(fs, DIR);
  await store.ensureFolder();
  for (const [name, text] of Object.entries(files)) await fs.writeTextSynced(`${store.folder}\\${name}`, text);
  return store;
}

describe("theme store", () => {
  it("looks in config\\themes and lists what is there", async () => {
    const empty = createThemeStore(new MemoryFs(), DIR);
    expect(empty.folder).toBe("C:\\data\\config\\themes");
    expect(await empty.list()).toEqual([]);
    const store = await withFiles({ "mine.json": JSON.stringify(mine) });
    expect(await store.list()).toEqual([mine]);
  });
  it("skips files that are not valid themes, or are named wrongly", async () => {
    const store = await withFiles({
      "mine.json": JSON.stringify(mine),
      "bad.json": "{ nope",
      "badcolour.json": JSON.stringify({ ...mine, id: "badcolour", brandAccent: "red" }),
      "wrongname.json": JSON.stringify({ ...mine, id: "other" }),
      "dark.json": JSON.stringify({ ...mine, id: "dark" }),
      "notes.txt": "hello",
    });
    expect((await store.list()).map((t) => t.id)).toEqual(["mine"]);
  });
  it("lists themes by name", async () => {
    const store = await withFiles({ "b.json": JSON.stringify({ ...mine, id: "b", name: "Beta" }), "a.json": JSON.stringify({ ...mine, id: "a", name: "Alpha" }) });
    expect((await store.list()).map((t) => t.name)).toEqual(["Alpha", "Beta"]);
  });
});

describe("theme store: the example file", () => {
  it("leaves example.json in the folder, a valid theme that is never listed", async () => {
    const fs = new MemoryFs();
    const store = createThemeStore(fs, DIR);
    await store.ensureFolder();
    const text = await fs.readText(`${store.folder}\\example.json`);
    expect(text).not.toBeNull();
    expect(parseThemeText(text ?? "").ok).toBe(true);
    expect(text).toContain("//");
    expect(await store.list()).toEqual([]);
  });
  it("does not list example.json however it is spelled, but lists a copy under its own name", async () => {
    const store = await withFiles({ "Example.JSON": JSON.stringify({ ...mine, id: "example" }), "mine.json": JSON.stringify(mine) });
    expect((await store.list()).map((t) => t.id)).toEqual(["mine"]);
  });
  it("replaces the plain example of earlier versions, and lists a commented copy of the template", async () => {
    const fs = new MemoryFs();
    const store = createThemeStore(fs, DIR);
    await store.ensureFolder();
    const file = `${store.folder}\\example.json`;
    const template = (await fs.readText(file)) ?? "";
    const older = { schemaVersion: 1, id: "example", name: "Example", base: "light", monacoTheme: "vs", chrome: { titleBarBg: "#0F6CBD", titleBarFg: "#FFFFFF", railBg: "#EEF3F8", askAiBg: "#C2410C", askAiFg: "#FFFFFF" }, brandAccent: "#0F6CBD", fluentOverrides: { colorBrandBackground: "#0F6CBD", colorNeutralBackground1: "#FFFFFF", colorNeutralStroke2: "#DCE3EA" } };
    await fs.writeTextSynced(file, `${JSON.stringify(older, null, 2)}\n`);
    await store.ensureFolder();
    expect(await fs.readText(file)).toBe(template);
    await fs.writeTextSynced(`${store.folder}\\copy.json`, template.replace('"id": "example"', '"id": "copy"').replace('"name": "Example"', '"name": "Copy"'));
    expect((await store.list()).map((x) => x.id)).toEqual(["copy"]);
  });
  it("keeps edits made to example.json", async () => {
    const fs = new MemoryFs();
    const store = createThemeStore(fs, DIR);
    await store.ensureFolder();
    await fs.writeTextSynced(`${store.folder}\\example.json`, "{ my notes }");
    await store.ensureFolder();
    expect(await fs.readText(`${store.folder}\\example.json`)).toBe("{ my notes }");
  });
});
