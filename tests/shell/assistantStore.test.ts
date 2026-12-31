import { describe, expect, it } from "vitest";
import { DEFAULT_ASSISTANT_SETTINGS } from "../../src/core/assistant/assistant";
import { ASSISTANT_SETTINGS_FILE, createAssistantStore } from "../../src/shell/assistantStore";
import { MemoryFs } from "../helpers/memoryFs";

const DIR = "C:\\data";
const FILE = `${DIR}\\${ASSISTANT_SETTINGS_FILE}`;

describe("assistant settings file", () => {
  it("gives Claude, not yet agreed, when there is no file", async () => {
    expect(await createAssistantStore(new MemoryFs(), DIR).load()).toEqual(DEFAULT_ASSISTANT_SETTINGS);
  });
  it("saves and loads a choice, including a custom address", async () => {
    const fs = new MemoryFs();
    const store = createAssistantStore(fs, DIR);
    const settings = { providerId: "custom" as const, customUrl: "https://example.com/?q={q}", acknowledged: true };
    expect(await store.save(settings)).toBe(true);
    expect(await createAssistantStore(fs, DIR).load()).toEqual(settings);
  });
  it("falls back to the defaults for a damaged or invalid file", async () => {
    const bad = [
      "{ nope",
      JSON.stringify({ schemaVersion: 1, providerId: "other", customUrl: null, acknowledged: false }),
      JSON.stringify({ schemaVersion: 1, providerId: "custom", customUrl: "http://example.com/?q={q}", acknowledged: false }),
      JSON.stringify({ schemaVersion: 2, providerId: "claude", customUrl: null, acknowledged: false }),
      JSON.stringify({ schemaVersion: 1, providerId: "claude", customUrl: null, acknowledged: false, extra: 1 }),
    ];
    for (const text of bad) {
      const fs = new MemoryFs();
      fs.files.set(FILE, text);
      expect(await createAssistantStore(fs, DIR).load()).toEqual(DEFAULT_ASSISTANT_SETTINGS);
    }
  });
});
