import { describe, expect, it } from "vitest";
import { resolveDataDir } from "../../../src/core/storage/dataDir";
import type { DataDirInputs, DataDirResult } from "../../../src/core/storage/dataDir";

const LOCAL = "C:\\Users\\tester\\AppData\\Local";

function inputs(over: Partial<DataDirInputs> & { existing?: readonly string[] } = {}): DataDirInputs {
  const existing = (over.existing ?? []).map((p) => p.toLowerCase());
  return {
    argv: over.argv ?? [],
    env: over.env ?? {},
    exeDir: over.exeDir ?? "D:\\Tools\\SQLSight",
    localAppData: "localAppData" in over ? over.localAppData : LOCAL,
    directoryExists: over.directoryExists ?? ((p) => Promise.resolve(existing.includes(p.toLowerCase()))),
  };
}

const run = (over?: Parameters<typeof inputs>[0]): Promise<DataDirResult> => resolveDataDir(inputs(over));

describe("data directory precedence", () => {
  it("1. the --data-dir flag wins over everything", async () => {
    const r = await run({
      argv: ["--data-dir", "E:\\flag"],
      env: { SQLSIGHT_DATA_DIR: "E:\\env" },
      existing: ["D:\\Tools\\SQLSight\\data"],
    });
    expect(r).toEqual({ ok: true, path: "E:\\flag", source: "flag" });
  });

  it("accepts --data-dir=value", async () => {
    expect(await run({ argv: ["--data-dir=E:\\flag"] })).toEqual({ ok: true, path: "E:\\flag", source: "flag" });
  });

  it("2. SQLSIGHT_DATA_DIR wins over portable mode and the default", async () => {
    const r = await run({ env: { SQLSIGHT_DATA_DIR: "E:\\env" }, existing: ["D:\\Tools\\SQLSight\\data"] });
    expect(r).toEqual({ ok: true, path: "E:\\env", source: "env" });
  });

  it("3. a data folder beside the exe turns on portable mode, over the default", async () => {
    const r = await run({ existing: ["D:\\Tools\\SQLSight\\data"] });
    expect(r).toEqual({ ok: true, path: "D:\\Tools\\SQLSight\\data", source: "portable" });
  });

  it("4. otherwise %LOCALAPPDATA%\\SQLSight", async () => {
    expect(await run()).toEqual({ ok: true, path: `${LOCAL}\\SQLSight`, source: "default" });
  });

  it("ignores an empty SQLSIGHT_DATA_DIR as unset", async () => {
    expect(await run({ env: { SQLSIGHT_DATA_DIR: "  " } })).toEqual({ ok: true, path: `${LOCAL}\\SQLSight`, source: "default" });
  });

  it("ignores flag-like text after --", async () => {
    expect(await run({ argv: ["--", "--data-dir", "E:\\x"] })).toEqual({ ok: true, path: `${LOCAL}\\SQLSight`, source: "default" });
  });

  it("canonicalises the chosen path", async () => {
    const r = await run({ argv: ["--data-dir", "e:/a/./b/../SQLSight/"] });
    expect(r).toEqual({ ok: true, path: "E:\\a\\SQLSight", source: "flag" });
  });

  it("portable detection is case-insensitive and handles a drive-root exe folder", async () => {
    expect(await run({ exeDir: "D:\\", existing: ["D:\\data"] })).toEqual({ ok: true, path: "D:\\data", source: "portable" });
    expect(await run({ exeDir: "d:\\tools\\sqlsight", existing: ["D:\\Tools\\SQLSight\\Data"] })).toMatchObject({ source: "portable" });
  });
});

describe("a present but invalid source is an error, never a silent fallback", () => {
  it("rejects a relative flag value instead of using the environment variable", async () => {
    const r = await run({ argv: ["--data-dir", "relative\\x"], env: { SQLSIGHT_DATA_DIR: "E:\\env" } });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.source).toBe("flag");
  });

  it("rejects a flag with no value", async () => {
    for (const argv of [["--data-dir"], ["--data-dir", "--other"], ["--data-dir="], ["--data-dir", ""]]) {
      const r = await run({ argv });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.source).toBe("flag");
    }
  });

  it("rejects a repeated flag", async () => {
    const r = await run({ argv: ["--data-dir", "E:\\a", "--data-dir=E:\\b"] });
    expect(!r.ok && r.message).toMatch(/more than once/);
  });

  it("rejects an invalid environment variable instead of using the default", async () => {
    for (const bad of ["relative", "C:\\a\\CON", "C:\\a?", "\\\\?\\C:\\x", "C:\\..\\x"]) {
      const r = await run({ env: { SQLSIGHT_DATA_DIR: bad } });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.source).toBe("env");
    }
  });

  it("rejects network folders with a clear message, for every source", async () => {
    const unc = "\\\\server\\share\\SQLSight";
    const a = await run({ argv: ["--data-dir", unc] });
    const b = await run({ env: { SQLSIGHT_DATA_DIR: unc } });
    for (const r of [a, b]) {
      expect(r.ok).toBe(false);
      expect(!r.ok && r.message).toMatch(/network/);
    }
  });
});

describe("never the roaming APPDATA folder", () => {
  it("errors when LOCALAPPDATA is missing, even if APPDATA is set", async () => {
    const r = await run({ localAppData: undefined, env: { APPDATA: "C:\\Users\\tester\\AppData\\Roaming" } });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toMatch(/LOCALAPPDATA/);
  });

  it("errors when LOCALAPPDATA is empty or unusable", async () => {
    for (const localAppData of ["", "  ", "relative", "\\\\server\\share"]) {
      expect((await run({ localAppData })).ok).toBe(false);
    }
  });

  it("never returns a path under Roaming", async () => {
    const r = await run({ env: { APPDATA: "C:\\Users\\tester\\AppData\\Roaming" } });
    expect(r.ok && r.path).not.toMatch(/Roaming/i);
  });
});
