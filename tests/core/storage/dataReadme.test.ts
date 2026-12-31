import { describe, expect, it } from "vitest";
import { DATA_README_TEXT, ensureDataReadme } from "../../../src/core/storage/dataReadme";
import { ASSISTANT_SETTINGS_FILE } from "../../../src/shell/assistantStore";
import { ENVIRONMENTS_FILE } from "../../../src/shell/environmentStore";
import { HISTORY_SETTINGS_FILE } from "../../../src/shell/historySettingsStore";
import { PREFERENCES_FILE } from "../../../src/shell/preferencesStore";
import { SESSION_FILE } from "../../../src/shell/sessionStore";
import { WORKSPACE_FILE } from "../../../src/shell/workspaceStore";
import { MemoryFs } from "../../helpers/memoryFs";

describe("data folder README", () => {
  it("names every file the app keeps there", () => {
    for (const name of [PREFERENCES_FILE, WORKSPACE_FILE, ENVIRONMENTS_FILE, ASSISTANT_SETTINGS_FILE, HISTORY_SETTINGS_FILE, SESSION_FILE, "history.db", "diagnostics.log", "example.json"]) {
      expect(DATA_README_TEXT).toContain(name);
    }
  });
  it("says what is never stored", () => {
    expect(DATA_README_TEXT).toMatch(/Passwords/);
    expect(DATA_README_TEXT).toMatch(/Query results/);
  });
  it("is plain ASCII with Windows line endings and no hidden characters", () => {
    // eslint-disable-next-line no-control-regex
    expect(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(DATA_README_TEXT)).toBe(true);
    expect(DATA_README_TEXT.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });
  it("is written once, in the data folder, and never overwritten", async () => {
    const fs = new MemoryFs();
    await ensureDataReadme(fs, "C:\\data\\");
    expect(await fs.readText("C:\\data\\README.txt")).toBe(DATA_README_TEXT);
    await fs.writeTextSynced("C:\\data\\README.txt", "my own notes");
    await ensureDataReadme(fs, "C:\\data");
    expect(await fs.readText("C:\\data\\README.txt")).toBe("my own notes");
  });
  it("does not stop the app when the folder cannot be written to", async () => {
    const fs = new MemoryFs();
    fs.writeTextSynced = () => Promise.reject(new Error("EACCES"));
    await expect(ensureDataReadme(fs, "C:\\data")).resolves.toBeUndefined();
  });
});
