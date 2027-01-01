import { describe, expect, it } from "vitest";
import { setup } from "../../helpers/handlers";

describe("Preferences", () => {
  it("gives the defaults, then returns what was saved", async () => {
    const s = setup();
    expect(await s.handlers.getPreferences({})).toEqual({ ok: true, value: { theme: "light", followSystemTheme: true, interfaceSize: 100, editorFontSize: 13, editorFont: "consolas", tabKey: "spaces2", wordWrap: false, lineNumbers: true, indentGuides: true, formatIndent: 2, format: { keywordCase: "preserve", commaPosition: "end", logicalOperator: "before", indentStyle: "standard", denseOperators: false, useTabs: false, expressionWidth: 50 }, showToolbar: true, showWhitespace: false, newTabEnvironmentId: null, rowLimit: 50, timeoutSeconds: 60, startPanelHidden: false, panelWidth: 260, resultsHeight: 280, diagnosticsEnabled: true } });
    const next = { theme: "dark" as const, followSystemTheme: true, interfaceSize: 150 as const, editorFontSize: 15, editorFont: "cascadia" as const, tabKey: "tab" as const, wordWrap: true, lineNumbers: false, indentGuides: false, formatIndent: 4 as const, format: { keywordCase: "upper" as const, commaPosition: "start" as const, logicalOperator: "after" as const, indentStyle: "tabularLeft" as const, denseOperators: true, useTabs: true, expressionWidth: 80 as const }, showToolbar: false, showWhitespace: true, newTabEnvironmentId: "env-1", rowLimit: 200, timeoutSeconds: 90, startPanelHidden: true, panelWidth: 300, resultsHeight: 320, diagnosticsEnabled: false };
    expect(await s.handlers.savePreferences({ preferences: next })).toEqual({ ok: true, value: next });
    expect(await s.handlers.getPreferences({})).toEqual({ ok: true, value: next });
  });
});

describe("themes", () => {
  it("lists the custom themes found, none to start with", async () => {
    const s = setup();
    expect(await s.handlers.listThemes({})).toEqual({ ok: true, value: { themes: [], rejected: [] } });
  });
  it("watches the themes folder only when asked to", async () => {
    const s = setup();
    await s.handlers.watchThemes({ on: true });
    await s.handlers.watchThemes({ on: false });
    expect(s.themeWatching).toEqual([true, false]);
  });
  it("deletes a custom theme, and says when it is not there", async () => {
    const s = setup();
    await s.files.writeTextSynced("C:\\data\\config\\themes\\mine.json", JSON.stringify({ schemaVersion: 2, id: "mine", name: "Mine", extends: "dark" }));
    expect(await s.handlers.deleteTheme({ id: "mine" })).toEqual({ ok: true, value: null });
    expect((await s.handlers.deleteTheme({ id: "mine" })).ok).toBe(false);
  });
  it("says that a theme file could not be deleted, without the path or the system error", async () => {
    const s = setup();
    const path = "C:\\data\\config\\themes\\mine.json";
    await s.files.writeTextSynced(path, JSON.stringify({ schemaVersion: 2, id: "mine", name: "Mine", extends: "dark" }));
    s.files.failNext("remove", "mine.json");
    expect(await s.handlers.deleteTheme({ id: "mine" })).toMatchObject({ ok: false, error: { message: "The theme file could not be deleted." } });
    expect(s.files.files.has(path)).toBe(true);
  });
  it("opens the themes folder", async () => {
    const s = setup();
    expect(await s.handlers.openThemesFolder({})).toEqual({ ok: true, value: null });
  });
  it("sets the window colours", async () => {
    const s = setup();
    expect(await s.handlers.applyWindowColours({ titleBar: "#1F1F1F", symbols: "#FFFFFF" })).toEqual({ ok: true, value: null });
  });
});
