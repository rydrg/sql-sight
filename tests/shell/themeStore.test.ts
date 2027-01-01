import { describe, expect, it } from "vitest";
import { parseThemeText } from "../../src/core/themes/themeFile";
import { MAX_THEME_FILE_CHARS, MAX_THEME_FILES, createThemeStore } from "../../src/shell/themeStore";
import { MemoryFs } from "../helpers/memoryFs";

const DIR = "C:\\data";
const theme = (id: string, name = id): string => JSON.stringify({ schemaVersion: 2, id, name, extends: "dark" });

async function withFiles(files: Record<string, string>) {
  const fs = new MemoryFs();
  const store = createThemeStore(fs, DIR);
  await store.ensureFolder();
  for (const [name, text] of Object.entries(files)) await fs.writeTextSynced(`${store.folder}\\${name}`, text);
  return store;
}

describe("theme store", () => {
  it("looks in config\\themes and lists what is there, by name", async () => {
    const empty = createThemeStore(new MemoryFs(), DIR);
    expect(empty.folder).toBe("C:\\data\\config\\themes");
    expect(await empty.list()).toEqual({ themes: [], rejected: [] });
    const store = await withFiles({ "b.json": theme("b", "Beta"), "a.json": theme("a", "Alpha") });
    expect((await store.list()).themes.map((t) => t.name)).toEqual(["Alpha", "Beta"]);
  });
  it("says why a file is left out", async () => {
    const store = await withFiles({
      "mine.json": theme("mine"),
      "bad.json": "{ nope",
      "big.json": " ".repeat(MAX_THEME_FILE_CHARS + 1),
      "dark.json": theme("dark"),
      "wrongname.json": theme("other"),
      "notes.txt": "hello",
    });
    const list = await store.list();
    expect(list.themes.map((t) => t.id)).toEqual(["mine"]);
    expect(list.rejected.map((r) => r.file)).toEqual(["bad.json", "big.json", "dark.json", "wrongname.json"]);
    expect(list.rejected.map((r) => r.reason)).toEqual([
      expect.stringContaining("not valid JSON"),
      expect.stringContaining("too large"),
      expect.stringContaining("built-in"),
      expect.stringContaining("other.json"),
    ]);
  });
  it("lists no more than the limit, and says so", async () => {
    const files = Object.fromEntries(Array.from({ length: MAX_THEME_FILES + 1 }, (_, i) => [`t${String(i)}.json`, theme(`t${String(i)}`)]));
    const list = await (await withFiles(files)).list();
    expect(list.themes).toHaveLength(MAX_THEME_FILES);
    expect(list.rejected).toHaveLength(1);
  });
});

describe("theme store: deleting", () => {
  it("deletes the file of a custom theme", async () => {
    const store = await withFiles({ "mine.json": theme("mine"), "other.json": theme("other") });
    expect(await store.remove("mine")).toBe(true);
    expect((await store.list()).themes.map((t) => t.id)).toEqual(["other"]);
    expect(await store.remove("mine")).toBe(false);
  });
  it("deletes nothing but a listed custom theme", async () => {
    const store = await withFiles({ "broken.json": "{ nope", "wrongname.json": theme("other") });
    for (const id of ["example", "dark", "theme.schema", "..\\mine", "broken", "wrongname", "other"]) expect(await store.remove(id)).toBe(false);
    expect((await store.list()).rejected).toHaveLength(2);
  });
  it("keeps a file that is too large to be listed", async () => {
    const store = await withFiles({ "big.json": `${theme("big")}${" ".repeat(MAX_THEME_FILE_CHARS)}` });
    expect(await store.remove("big")).toBe(false);
  });
  it("keeps a file whose name differs only in capital letters, as Windows would find it", async () => {
    /** As on Windows: a path finds a file whatever its capital letters are. */
    class WindowsFs extends MemoryFs {
      private actual(path: string): string {
        return [...this.files.keys()].find((k) => k.toLowerCase() === path.toLowerCase()) ?? path;
      }
      override readText(path: string): Promise<string | null> {
        return super.readText(this.actual(path));
      }
      override remove(path: string): Promise<void> {
        return super.remove(this.actual(path));
      }
    }
    const fs = new WindowsFs();
    const store = createThemeStore(fs, DIR);
    await fs.writeTextSynced(`${store.folder}\\Mine.json`, theme("mine"));
    expect(await store.remove("mine")).toBe(false);
    expect(fs.files.has(`${store.folder}\\Mine.json`)).toBe(true);
  });
});

describe("theme store: the files of the app", () => {
  it("leaves an example and a schema in the folder, neither of them listed", async () => {
    const fs = new MemoryFs();
    const store = createThemeStore(fs, DIR);
    await store.ensureFolder();
    expect(parseThemeText((await fs.readText(`${store.folder}\\example.json`)) ?? "").ok).toBe(true);
    expect(await fs.readText(`${store.folder}\\theme.schema.json`)).toContain("allowComments");
    expect(await store.list()).toEqual({ themes: [], rejected: [] });
  });
  it("keeps edits to the example, and puts the schema right", async () => {
    const fs = new MemoryFs();
    const store = createThemeStore(fs, DIR);
    await store.ensureFolder();
    await fs.writeTextSynced(`${store.folder}\\example.json`, "{ my notes }");
    await fs.writeTextSynced(`${store.folder}\\theme.schema.json`, "{}");
    await store.ensureFolder();
    expect(await fs.readText(`${store.folder}\\example.json`)).toBe("{ my notes }");
    expect(await fs.readText(`${store.folder}\\theme.schema.json`)).toContain("allowComments");
  });
  it("does not list the example however it is spelled", async () => {
    const store = await withFiles({ "Example.JSON": theme("example") });
    expect((await store.list()).themes).toEqual([]);
  });
});
