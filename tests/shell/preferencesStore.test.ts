import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES } from "../../src/core/preferences/preferences";
import { PREFERENCES_FILE, createPreferencesStore } from "../../src/shell/preferencesStore";
import { MemoryFs } from "../helpers/memoryFs";

const DIR = "C:\\data";
const FILE = `${DIR}\\${PREFERENCES_FILE}`;

describe("preferences file", () => {
  it("gives the defaults when there is no file", async () => {
    expect(await createPreferencesStore(new MemoryFs(), DIR).load()).toEqual(DEFAULT_PREFERENCES);
  });
  it("saves and loads the choices", async () => {
    const fs = new MemoryFs();
    const prefs = { theme: "dark" as const, followSystemTheme: true, interfaceSize: 150 as const, editorFontSize: 16, editorFont: "courier" as const, tabKey: "tab" as const, wordWrap: true, lineNumbers: false, indentGuides: true, formatIndent: 4 as const, format: { keywordCase: "lower" as const, commaPosition: "start" as const, logicalOperator: "after" as const, indentStyle: "tabularRight" as const, denseOperators: true, useTabs: false, expressionWidth: 120 as const }, showToolbar: false, showWhitespace: true, newTabEnvironmentId: "env-1", rowLimit: 200, timeoutSeconds: 90, startPanelHidden: true, panelWidth: 300, resultsHeight: 320, diagnosticsEnabled: false };
    expect(await createPreferencesStore(fs, DIR).save(prefs)).toBe(true);
    expect(await createPreferencesStore(fs, DIR).load()).toEqual(prefs);
  });
  it("reads a file saved before the toolbar and format options existed, using their defaults", async () => {
    const fs = new MemoryFs();
    fs.files.set(FILE, JSON.stringify({ schemaVersion: 1, theme: "dark", editorFontSize: 14, editorFont: "consolas", tabKey: "spaces2", wordWrap: true, lineNumbers: true, indentGuides: true, formatIndent: 4, newTabEnvironmentId: null }));
    const loaded = await createPreferencesStore(fs, DIR).load();
    expect(loaded).toMatchObject({ theme: "dark", editorFontSize: 14, formatIndent: 4, showToolbar: true, showWhitespace: false, followSystemTheme: false });
    expect(loaded.format.commaPosition).toBe("end");
  });
  it("keeps the correct settings of a file with a wrong one, says so once, and saves the corrected file", async () => {
    const good = { ...DEFAULT_PREFERENCES, theme: "dark", rowLimit: 500 };
    for (const wrong of [{ editorFontSize: 99 }, { format: { keywordCase: "shout" } }, { showToolbar: "yes" }, { newTabEnvironmentId: "a/b" }]) {
      const fs = new MemoryFs();
      fs.files.set(FILE, JSON.stringify({ schemaVersion: 1, ...good, ...wrong, addedLater: 1 }));
      const notes: string[] = [];
      const store = createPreferencesStore(fs, DIR, (note) => { notes.push(note); });
      expect(await store.load()).toEqual(good);
      expect(await store.load()).toEqual(good);
      expect(notes).toHaveLength(1);
      expect(notes[0]).toContain((Object.keys(wrong)[0] ?? "").slice(0, 3).toLowerCase());
    }
  });
  it("uses the backup of a file that is not JSON, and says so once", async () => {
    const fs = new MemoryFs();
    const notes: string[] = [];
    const store = createPreferencesStore(fs, DIR, (note) => { notes.push(note); });
    await store.save({ ...DEFAULT_PREFERENCES, rowLimit: 500 });
    await store.save({ ...DEFAULT_PREFERENCES, rowLimit: 600 });
    fs.files.set(FILE, "{ nope");
    expect((await store.load()).rowLimit).toBe(500);
    expect((await store.load()).rowLimit).toBe(500);
    expect(notes).toEqual(["SQL Sight could not read the settings file. It uses the last backup."]);
  });
  it("does not change the file of a newer version", async () => {
    const fs = new MemoryFs();
    const text = JSON.stringify({ schemaVersion: 2, ...DEFAULT_PREFERENCES });
    fs.files.set(FILE, text);
    const notes: string[] = [];
    expect(await createPreferencesStore(fs, DIR, (note) => { notes.push(note); }).load()).toEqual(DEFAULT_PREFERENCES);
    expect(notes).toHaveLength(1);
    expect(fs.files.get(FILE)).toBe(text);
  });
  it("falls back to the defaults for a damaged or invalid file", async () => {
    const ok = { schemaVersion: 1, theme: "splash", editorFontSize: 13, editorFont: "consolas", tabKey: "spaces2", wordWrap: false, lineNumbers: true, indentGuides: true, formatIndent: 2, format: { keywordCase: "preserve", commaPosition: "end", logicalOperator: "before", indentStyle: "standard", denseOperators: false, useTabs: false, expressionWidth: 50 }, showToolbar: true, showWhitespace: false, newTabEnvironmentId: null };
    const bad = ["{ nope", JSON.stringify({ ...ok, theme: "Pink Sky" }), JSON.stringify({ ...ok, editorFontSize: 99 }), JSON.stringify({ ...ok, formatIndent: 3 }), JSON.stringify({ ...ok, newTabEnvironmentId: "a/b" }), JSON.stringify({ ...ok, schemaVersion: 2 }), JSON.stringify({ ...ok, extra: 1 }), JSON.stringify({ ...ok, format: { ...ok.format, keywordCase: "shout" } }), JSON.stringify({ ...ok, showToolbar: "yes" }), JSON.stringify({ ...ok, editorFont: "x" })];
    for (const text of bad) {
      const fs = new MemoryFs();
      fs.files.set(FILE, text);
      expect(await createPreferencesStore(fs, DIR).load()).toEqual(DEFAULT_PREFERENCES);
    }
  });
});
