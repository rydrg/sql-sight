import { describe, expect, it } from "vitest";
import { DEFAULT_HISTORY_SETTINGS, validateStoredSettings } from "../../src/core/history/history";
import { createHistorySettingsStore, HISTORY_SETTINGS_FILE } from "../../src/shell/historySettingsStore";
import { MemoryFs } from "../helpers/memoryFs";

const DIR = "C:\\data";
const FILE = `${DIR}\\${HISTORY_SETTINGS_FILE}`;

describe("history settings file", () => {
  it("gives the defaults when there is no file", async () => {
    expect(await createHistorySettingsStore(new MemoryFs(), DIR).load()).toEqual(DEFAULT_HISTORY_SETTINGS);
  });
  it("saves and loads settings, including no day limit", async () => {
    const fs = new MemoryFs();
    const store = createHistorySettingsStore(fs, DIR);
    expect(await store.save({ enabled: false, maxEntries: 25, retentionDays: null })).toBe(true);
    expect(await createHistorySettingsStore(fs, DIR).load()).toEqual({ enabled: false, maxEntries: 25, retentionDays: null });
  });
  it("falls back to the defaults for a damaged or invalid file", async () => {
    for (const bad of ["{ not json", JSON.stringify({ schemaVersion: 1, enabled: "yes", maxEntries: 5, retentionDays: 1 }), JSON.stringify({ schemaVersion: 1, enabled: true, maxEntries: 0, retentionDays: 1 }), JSON.stringify({ schemaVersion: 1, enabled: true, maxEntries: 5, retentionDays: 1, extra: 1 }), JSON.stringify({ schemaVersion: 9, enabled: true, maxEntries: 5, retentionDays: 1 })]) {
      const fs = new MemoryFs();
      fs.files.set(FILE, bad);
      expect(await createHistorySettingsStore(fs, DIR).load()).toEqual(DEFAULT_HISTORY_SETTINGS);
    }
  });
  it("validates stored settings strictly", () => {
    expect(validateStoredSettings(null).ok).toBe(false);
    expect(validateStoredSettings([]).ok).toBe(false);
    expect(validateStoredSettings({ schemaVersion: 1, enabled: true, maxEntries: 10, retentionDays: 30 }).ok).toBe(true);
  });
});
