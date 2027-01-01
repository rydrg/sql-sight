import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDiagnosticLog, LOG_HEADER } from "../../src/shell/diagnosticLog";

let dir = "";
afterEach(async () => {
  if (dir !== "") await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
  dir = "";
});
const makeDir = async (): Promise<string> => {
  dir = await mkdtemp(join(tmpdir(), "sqlsight-log-"));
  return dir;
};

describe("diagnostic log file", () => {
  it("appends lines in order under logs\\diagnostics.log", async () => {
    const log = createDiagnosticLog(await makeDir(), () => "T");
    log.sink("one", { n: 1 });
    log.sink("two", { n: 2 });
    await log.flush();
    expect(await readFile(log.file, "utf8")).toBe(`${LOG_HEADER}\nT one n=1\nT two n=2\n`);
    expect(log.file.endsWith(join("logs", "diagnostics.log"))).toBe(true);
  });
  it("moves a full log aside instead of growing without bound", async () => {
    const log = createDiagnosticLog(await makeDir(), () => "T", 40);
    for (let i = 0; i < 6; i += 1) log.sink("event", { value: "x".repeat(20) });
    await log.flush();
    const files = (await readdir(log.folder)).sort();
    expect(files).toEqual(["diagnostics.1.log", "diagnostics.log"]);
    for (const name of files) expect((await readFile(join(log.folder, name), "utf8")).startsWith(`${LOG_HEADER}\n`)).toBe(true);
  });
  it("deletes logs of the older format once, and keeps its own", async () => {
    const folder = join(await makeDir(), "logs");
    await mkdir(folder);
    for (const name of ["diagnostics.log", "diagnostics.1.log"]) await writeFile(join(folder, name), 'T query.end message="ORA-01722: value SECRET"\n');
    await writeFile(join(folder, "notes.txt"), "mine");
    const log = createDiagnosticLog(dir, () => "T");
    void log.removeOldFormat();
    log.sink("app.start");
    await log.flush();
    expect((await readdir(folder)).sort()).toEqual(["diagnostics.log", "notes.txt"]);
    const next = createDiagnosticLog(dir, () => "T");
    await next.removeOldFormat();
    expect(await readFile(next.file, "utf8")).toBe(`${LOG_HEADER}\nT app.start\n`);
  });
  it("makes nothing when there is no log to clean", async () => {
    const log = createDiagnosticLog(await makeDir(), () => "T");
    await log.removeOldFormat();
    expect(await readdir(dir)).toEqual([]);
  });
  it("never throws when the folder cannot be written", async () => {
    const log = createDiagnosticLog(join(await makeDir(), "missing\\\u0000bad"), () => "T");
    expect(() => { log.sink("event"); }).not.toThrow();
    await expect(log.flush()).resolves.toBeUndefined();
  });
});
