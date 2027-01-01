import { describe, expect, it } from "vitest";
import { createWindowStateStore } from "../../src/shell/windowStateStore";
import { MemoryFs } from "../helpers/memoryFs";

const PATH = "C:\\data\\window.json";
const state = { x: 10, y: 20, width: 1200, height: 800, maximized: true };

describe("window.json", () => {
  it("gives back the size and position that were saved", async () => {
    const fs = new MemoryFs();
    await createWindowStateStore(fs, "C:\\data\\").save(state);
    expect([...fs.files.keys()]).toEqual([PATH]);
    expect(JSON.parse(fs.files.get(PATH) ?? "")).toEqual({ schemaVersion: 1, ...state });
    expect(await createWindowStateStore(fs, "C:\\data").load()).toMatchObject(state);
  });
  it("means the default size when the file is not there", async () => {
    expect(await createWindowStateStore(new MemoryFs(), "C:\\data").load()).toBeNull();
  });
  it.each([
    ["no JSON", "{"],
    ["a size of nothing", JSON.stringify({ schemaVersion: 1, ...state, width: 0 })],
    ["text for a number", JSON.stringify({ schemaVersion: 1, ...state, x: "10" })],
    ["a version this app does not know", JSON.stringify({ schemaVersion: 99, ...state })],
  ])("means the default size when the file has %s", async (_name, text) => {
    const fs = new MemoryFs();
    fs.files.set(PATH, text);
    expect(await createWindowStateStore(fs, "C:\\data").load()).toBeNull();
  });
  it("does not stop the window from closing when it cannot be written", async () => {
    const fs = new MemoryFs();
    fs.failNext("writeTextSynced", "window.json", 99);
    await expect(createWindowStateStore(fs, "C:\\data").save(state)).resolves.toBeUndefined();
    expect(fs.files.has(PATH)).toBe(false);
  });
});
