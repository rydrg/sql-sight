import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readJsonWithRecovery, writeJsonAtomic, type Validation } from "../../src/core/storage/jsonStore";
import { createNodeExportWriter, createNodeFileSystem, retryTransient } from "../../src/shell/nodeFileSystem";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "sqlsight-fs-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
});
const fs = createNodeFileSystem();

describe("node file system adapter", () => {
  it("writes and reads text, including non-ASCII", async () => {
    const p = join(dir, "a.txt");
    await fs.writeTextSynced(p, "héllo 日本\n");
    expect(await fs.readText(p)).toBe("héllo 日本\n");
  });
  it("returns null for a missing file", async () => {
    expect(await fs.readText(join(dir, "nope.txt"))).toBeNull();
  });
  it("replaces an existing file on rename", async () => {
    const a = join(dir, "a.txt");
    const b = join(dir, "b.txt");
    await writeFile(a, "new");
    await writeFile(b, "old");
    await fs.rename(a, b);
    expect(await readFile(b, "utf8")).toBe("new");
    expect(await fs.readText(a)).toBeNull();
  });
  it("copies over an existing file and leaves the source", async () => {
    const a = join(dir, "a.txt");
    const b = join(dir, "b.txt");
    await writeFile(a, "one");
    await writeFile(b, "two");
    await fs.copy(a, b);
    expect(await readFile(b, "utf8")).toBe("one");
    expect(await readFile(a, "utf8")).toBe("one");
  });
  it("removes a file and tolerates one that is already gone", async () => {
    const a = join(dir, "a.txt");
    await writeFile(a, "x");
    await fs.remove(a);
    await fs.remove(a);
    expect(await fs.readText(a)).toBeNull();
  });
  it("creates nested folders and accepts an existing one", async () => {
    const d = join(dir, "x", "y", "z");
    await fs.makeDir(d);
    await fs.makeDir(d);
    await fs.writeTextSynced(join(d, "f.txt"), "ok");
    expect(await fs.readText(join(d, "f.txt"))).toBe("ok");
  });
  it("refuses relative, traversal and device paths", async () => {
    await expect(fs.readText("relative.txt")).rejects.toThrow(/Refusing/);
    await expect(fs.writeTextSynced("C:\\a\\..\\..\\evil.txt", "x")).rejects.toThrow(/Refusing/);
    await expect(fs.readText("\\\\?\\C:\\Windows\\win.ini")).rejects.toThrow(/Refusing/);
    await expect(fs.readText(join(dir, "a.txt:stream"))).rejects.toThrow(/Refusing/);
    await expect(fs.remove("C:\\CON")).rejects.toThrow(/Refusing/);
  });
  it("raises real errors instead of hiding them", async () => {
    await expect(fs.writeTextSynced(join(dir, "missing", "f.txt"), "x")).rejects.toThrow();
    await expect(fs.readText(dir)).rejects.toThrow();
  });
});

describe("JSON store on the real file system", () => {
  interface Doc {
    schemaVersion: number;
    name: string;
  }
  const validate = (v: unknown): Validation<Doc> =>
    typeof v === "object" && v !== null && "name" in v && typeof v.name === "string" && "schemaVersion" in v && typeof v.schemaVersion === "number"
      ? { ok: true, value: { schemaVersion: v.schemaVersion, name: v.name } }
      : { ok: false, message: "bad" };
  const opts = { supportedVersion: 1, validate, keepBackups: 3 };

  it("writes atomically, keeps backups and leaves no temp files", async () => {
    const p = join(dir, "doc.json");
    for (const name of ["one", "two", "three", "four", "five"]) {
      expect((await writeJsonAtomic(fs, p, { schemaVersion: 1, name }, opts)).ok).toBe(true);
    }
    const files = (await readdir(dir)).sort();
    expect(files).toEqual(["doc.json", "doc.json.bak1", "doc.json.bak2", "doc.json.bak3"]);
    const loaded = await readJsonWithRecovery(fs, p, opts);
    expect(loaded.ok && loaded.value.value.name).toBe("five");
  });
  it("recovers from a damaged main file using a backup", async () => {
    const p = join(dir, "doc.json");
    await writeJsonAtomic(fs, p, { schemaVersion: 1, name: "good" }, opts);
    await writeJsonAtomic(fs, p, { schemaVersion: 1, name: "better" }, opts);
    await writeFile(p, '{"schemaVersion":1,"na');
    const loaded = await readJsonWithRecovery(fs, p, opts);
    expect(loaded.ok && loaded.value.value.name).toBe("good");
    expect(loaded.ok && loaded.value.recoveredFrom).not.toBeNull();
  });
});

describe("node file system adapter: exists", () => {
  it("reports files, missing files and refuses bad paths", async () => {
    const p = join(dir, "a.txt");
    expect(await fs.exists(p)).toBe(false);
    await writeFile(p, "x");
    expect(await fs.exists(p)).toBe(true);
    await expect(fs.exists("relative.txt")).rejects.toThrow(/Refusing/);
  });
});

describe("retryTransient", () => {
  const lock = (code: string): Error => Object.assign(new Error("locked"), { code });
  it("retries short-lived Windows lock errors and then succeeds", async () => {
    let calls = 0;
    const result = await retryTransient(() => {
      calls += 1;
      return calls < 3 ? Promise.reject(lock("EPERM")) : Promise.resolve("done");
    }, [1, 1, 1]);
    expect(result).toBe("done");
    expect(calls).toBe(3);
  });
  it("gives up after the last delay and throws the error", async () => {
    let calls = 0;
    await expect(
      retryTransient(() => {
        calls += 1;
        return Promise.reject(lock("EBUSY"));
      }, [1, 1]),
    ).rejects.toThrow("locked");
    expect(calls).toBe(3);
  });
  it("does not retry other errors", async () => {
    let calls = 0;
    await expect(
      retryTransient(() => {
        calls += 1;
        return Promise.reject(lock("ENOSPC"));
      }, [1, 1, 1]),
    ).rejects.toThrow();
    expect(calls).toBe(1);
  });
});

describe("export writer", () => {
  it("writes text and binary data exactly", async () => {
    const writer = createNodeExportWriter();
    await writer.write(join(dir, "a.csv"), "é,日本\r\n");
    const bytes = Uint8Array.from([0, 1, 2, 250, 255]);
    await writer.write(join(dir, "b.xlsx"), bytes);
    expect(await readFile(join(dir, "a.csv"), "utf8")).toBe("é,日本\r\n");
    expect([...(await readFile(join(dir, "b.xlsx")))]).toEqual([0, 1, 2, 250, 255]);
  });
  it("replaces an existing file and refuses bad paths", async () => {
    const writer = createNodeExportWriter();
    await writeFile(join(dir, "a.csv"), "old old old");
    await writer.write(join(dir, "a.csv"), "new");
    expect(await readFile(join(dir, "a.csv"), "utf8")).toBe("new");
    await expect(writer.write("relative.csv", "x")).rejects.toThrow(/Refusing/);
    await expect(writer.write("C:\\a.csv:stream", "x")).rejects.toThrow(/Refusing/);
  });
});
