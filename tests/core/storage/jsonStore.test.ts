import { describe, expect, it } from "vitest";
import { backupPath, findForbiddenKey, readJsonWithRecovery, writeJsonAtomic } from "../../../src/core/storage/jsonStore";
import type { Validation } from "../../../src/core/storage/jsonStore";
import { MemoryFs } from "../../helpers/memoryFs";

interface Session {
  readonly schemaVersion: number;
  readonly tabs: readonly string[];
}

function validateSession(value: unknown): Validation<Session> {
  if (typeof value !== "object" || value === null) return { ok: false, message: "not an object" };
  const v = value as { schemaVersion?: unknown; tabs?: unknown };
  if (typeof v.schemaVersion !== "number") return { ok: false, message: "bad version" };
  if (!Array.isArray(v.tabs) || !v.tabs.every((t) => typeof t === "string")) return { ok: false, message: "tabs must be strings" };
  return { ok: true, value: { schemaVersion: v.schemaVersion, tabs: v.tabs } };
}

const PATH = "C:\\Data\\session\\session.json";
const opts = (keepBackups = 3): { supportedVersion: number; validate: typeof validateSession; keepBackups: number } => ({ supportedVersion: 2, validate: validateSession, keepBackups });
const session = (...tabs: string[]): Session => ({ schemaVersion: 1, tabs });

async function write(fs: MemoryFs, s: Session, keep = 3): Promise<string> {
  const r = await writeJsonAtomic(fs, PATH, s, opts(keep));
  return r.ok ? "ok" : r.error.kind;
}

async function read(fs: MemoryFs, keep = 3): Promise<{ tabs: readonly string[] | null; from: string | null; error: string | null }> {
  const r = await readJsonWithRecovery(fs, PATH, opts(keep));
  return r.ok ? { tabs: r.value.value.tabs, from: r.value.recoveredFrom, error: null } : { tabs: null, from: null, error: r.error.kind };
}

describe("writeJsonAtomic", () => {
  it("makes a backup only when the newest one is old enough, for a file that changes often", async () => {
    const fs = new MemoryFs();
    // MemoryFs counts writes instead of time.
    let now = 0;
    const save = (tab: string) => writeJsonAtomic(fs, PATH, session(tab), { ...opts(3), backupInterval: { ms: 100, nowMs: () => now } });
    for (const tab of ["a", "b", "c", "d"]) await save(tab);
    expect(JSON.parse(fs.files.get(backupPath(PATH, 1)) ?? "")).toMatchObject({ tabs: ["a"] });
    expect(fs.files.has(backupPath(PATH, 2))).toBe(false);
    now = 1000;
    await save("e");
    expect(JSON.parse(fs.files.get(backupPath(PATH, 1)) ?? "")).toMatchObject({ tabs: ["d"] });
    expect(JSON.parse(fs.files.get(backupPath(PATH, 2)) ?? "")).toMatchObject({ tabs: ["a"] });
  });
  it("writes pretty JSON with schemaVersion and leaves no temp file", async () => {
    const fs = new MemoryFs();
    expect(await write(fs, session("a.sql"))).toBe("ok");
    const text = fs.files.get(PATH) ?? "";
    expect(JSON.parse(text)).toEqual({ schemaVersion: 1, tabs: ["a.sql"] });
    expect(text.endsWith("\n")).toBe(true);
    expect([...fs.files.keys()]).toEqual([PATH]);
  });

  it("writes the temp file in the same folder before renaming it over the target", async () => {
    const fs = new MemoryFs();
    await write(fs, session("a"));
    expect(fs.log).toEqual([`write ${PATH}.tmp`, `rename ${PATH}.tmp -> ${PATH}`]);
  });

  it("round-trips through read", async () => {
    const fs = new MemoryFs();
    await write(fs, session("a", "b"));
    expect(await read(fs)).toEqual({ tabs: ["a", "b"], from: null, error: null });
  });

  it("keeps the requested number of backups, newest first", async () => {
    const fs = new MemoryFs();
    for (let i = 1; i <= 7; i += 1) await write(fs, session(`v${String(i)}`), 3);
    const tabs = (p: string): unknown => (JSON.parse(fs.files.get(p) ?? "null") as Session | null)?.tabs[0];
    expect(tabs(PATH)).toBe("v7");
    expect(tabs(backupPath(PATH, 1))).toBe("v6");
    expect(tabs(backupPath(PATH, 2))).toBe("v5");
    expect(tabs(backupPath(PATH, 3))).toBe("v4");
    expect(fs.files.has(backupPath(PATH, 4))).toBe(false);
  });

  it("keeps no backups when asked for zero, and caps at five", async () => {
    const none = new MemoryFs();
    await write(none, session("a"), 0);
    await write(none, session("b"), 0);
    expect(none.files.has(backupPath(PATH, 1))).toBe(false);

    const many = new MemoryFs();
    for (let i = 0; i < 10; i += 1) await write(many, session(String(i)), 99);
    expect(many.files.has(backupPath(PATH, 5))).toBe(true);
    expect(many.files.has(backupPath(PATH, 6))).toBe(false);
  });
});

describe("crash safety: the target is always a complete file", () => {
  it("keeps the old file when the final rename fails", async () => {
    const fs = new MemoryFs();
    await write(fs, session("old"));
    fs.failNext("rename", ".tmp");
    expect(await write(fs, session("new"))).toBe("io");
    expect(await read(fs)).toMatchObject({ tabs: ["old"] });
    expect(fs.files.has(`${PATH}.tmp`)).toBe(false);
  });

  it("keeps the old file when the temp write is cut short", async () => {
    const fs = new MemoryFs();
    await write(fs, session("old"));
    fs.failNext("writeTextSynced", ".tmp", 1, true);
    expect(await write(fs, session("new"))).toBe("io");
    expect(await read(fs)).toMatchObject({ tabs: ["old"], from: null });
    expect(fs.files.has(`${PATH}.tmp`)).toBe(false);
  });

  it("keeps the old file when backup rotation fails", async () => {
    const fs = new MemoryFs();
    await write(fs, session("v1"));
    await write(fs, session("v2"));
    fs.failNext("copy", PATH);
    expect(await write(fs, session("v3"))).toBe("io");
    expect(await read(fs)).toMatchObject({ tabs: ["v2"], from: null });
  });

  it("survives a stale temp file left by a real crash", async () => {
    const fs = new MemoryFs();
    await write(fs, session("old"));
    fs.files.set(`${PATH}.tmp`, '{"schemaVersion":1,"tabs":["ha'); // power cut mid-write
    expect(await read(fs)).toMatchObject({ tabs: ["old"], from: null });
    expect(await write(fs, session("new"))).toBe("ok");
    expect(await read(fs)).toMatchObject({ tabs: ["new"] });
  });

  it("reports an I/O failure as a typed error, not a throw", async () => {
    const fs = new MemoryFs();
    fs.failNext("makeDir", "session");
    expect(await write(fs, session("a"))).toBe("io");
  });
});

describe("recovery (session backups)", () => {
  async function withBackups(): Promise<MemoryFs> {
    const fs = new MemoryFs();
    for (const v of ["v1", "v2", "v3"]) await write(fs, session(v));
    return fs; // main=v3, bak1=v2, bak2=v1
  }

  it("falls back to the newest backup when the file is cut short", async () => {
    const fs = await withBackups();
    fs.files.set(PATH, '{"schemaVersion":1,"tabs":["v3"');
    expect(await read(fs)).toEqual({ tabs: ["v2"], from: backupPath(PATH, 1), error: null });
  });

  it("falls back when the file is empty, binary or the wrong shape", async () => {
    for (const bad of ["", "\u0000\u0000", "[]", "null", '"text"', "123", '{"schemaVersion":1,"tabs":"x"}', '{"tabs":[]}', '{"schemaVersion":0,"tabs":[]}', '{"schemaVersion":1.5,"tabs":[]}', '{"schemaVersion":"1","tabs":[]}']) {
      const fs = await withBackups();
      fs.files.set(PATH, bad);
      expect(await read(fs)).toMatchObject({ tabs: ["v2"], from: backupPath(PATH, 1) });
    }
  });

  it("skips a damaged backup and uses the next valid one", async () => {
    const fs = await withBackups();
    fs.files.set(PATH, "garbage");
    fs.files.set(backupPath(PATH, 1), "garbage too");
    expect(await read(fs)).toEqual({ tabs: ["v1"], from: backupPath(PATH, 2), error: null });
  });

  it("recovers when the main file is missing but a backup exists", async () => {
    const fs = await withBackups();
    fs.files.delete(PATH);
    expect(await read(fs)).toMatchObject({ tabs: ["v2"], from: backupPath(PATH, 1) });
  });

  it("reports corrupt when nothing valid remains, and changes nothing", async () => {
    const fs = await withBackups();
    for (const p of [PATH, backupPath(PATH, 1), backupPath(PATH, 2)]) fs.files.set(p, "garbage");
    const before = new Map(fs.files);
    expect(await read(fs)).toEqual({ tabs: null, from: null, error: "corrupt" });
    expect(fs.files).toEqual(before);
  });

  it("reports missing when there is no file and no backup", async () => {
    expect(await read(new MemoryFs())).toEqual({ tabs: null, from: null, error: "missing" });
  });

  it("does not look at backups beyond the configured count", async () => {
    const fs = await withBackups();
    fs.files.set(PATH, "garbage");
    fs.files.set(backupPath(PATH, 1), "garbage");
    expect(await read(fs, 1)).toMatchObject({ error: "corrupt" });
  });

  it("a damaged file does not push a good backup out when the next write happens", async () => {
    const fs = await withBackups(); // main=v3, bak1=v2, bak2=v1
    fs.files.set(PATH, "garbage");
    expect(await write(fs, session("v4"))).toBe("ok");
    expect(fs.files.get(`${PATH}.corrupt`)).toBe("garbage");
    expect(await read(fs)).toMatchObject({ tabs: ["v4"], from: null });
    const bak1 = JSON.parse(fs.files.get(backupPath(PATH, 1)) ?? "null") as Session;
    expect(bak1.tabs).toEqual(["v2"]);
    expect([...fs.files.values()].some((v) => v === "garbage" && v !== fs.files.get(`${PATH}.corrupt`))).toBe(false);
  });
});

describe("schema versions", () => {
  it("refuses to read a file written by a newer version, even when backups exist", async () => {
    const fs = new MemoryFs();
    await write(fs, session("v1"));
    await write(fs, session("v2"));
    fs.files.set(PATH, JSON.stringify({ schemaVersion: 3, tabs: ["future"] }));
    const r = await readJsonWithRecovery(fs, PATH, opts());
    expect(r).toEqual({ ok: false, error: { kind: "unsupported_version", found: 3, supported: 2 } });
  });

  it("refuses to overwrite a file written by a newer version", async () => {
    const fs = new MemoryFs();
    const future = JSON.stringify({ schemaVersion: 9, tabs: ["future"] });
    fs.files.set(PATH, future);
    const r = await writeJsonAtomic(fs, PATH, session("mine"), opts());
    expect(r).toEqual({ ok: false, error: { kind: "unsupported_version", found: 9, supported: 2 } });
    expect(fs.files.get(PATH)).toBe(future);
  });

  it("rejects data with a bad or too-new schemaVersion", async () => {
    const fs = new MemoryFs();
    for (const v of [0, -1, 1.5, 3, Number.NaN]) {
      expect(await write(fs, { schemaVersion: v, tabs: [] })).toBe("corrupt");
    }
    expect(fs.files.size).toBe(0);
  });

  it("rejects data that fails its own validator, writing nothing", async () => {
    const fs = new MemoryFs();
    const r = await writeJsonAtomic(fs, PATH, { schemaVersion: 1, tabs: [1] } as unknown as Session, opts());
    expect(r.ok).toBe(false);
    expect(fs.files.size).toBe(0);
  });
});

describe("no secrets in files", () => {
  it.each([
    ["password", { schemaVersion: 1, tabs: [], password: "x" }, "$.password"],
    ["nested token", { schemaVersion: 1, tabs: [], auth: { accessToken: "x" } }, "$.auth.accessToken"],
    ["inside an array", { schemaVersion: 1, tabs: [], envs: [{ name: "a" }, { Authorization: "Basic x" }] }, "$.envs[1].Authorization"],
    ["cookie, any case", { schemaVersion: 1, tabs: [], COOKIE: "x" }, "$.COOKIE"],
    ["api key", { schemaVersion: 1, tabs: [], api_key: "x" }, "$.api_key"],
  ])("refuses %s and writes nothing", async (_name, data, keyPath) => {
    const fs = new MemoryFs();
    const r = await writeJsonAtomic(fs, PATH, data as unknown as Session, { ...opts(), validate: (v) => ({ ok: true, value: v as Session }) });
    expect(r).toEqual({ ok: false, error: { kind: "forbidden_content", keyPath } });
    expect(fs.log).toEqual([]);
  });

  it("allows names that only resemble secret keys", () => {
    expect(findForbiddenKey({ authMode: "basic", passwordHint: "none", tokenCount: 1, environmentId: "a" })).toBeNull();
  });
});

describe("read never throws on garbage", () => {
  it("returns a typed error for odd file contents", async () => {
    for (const text of ["", "{", "}", "\u0000", "[[[[", "9".repeat(100000), '{"schemaVersion":1e999,"tabs":[]}']) {
      const fs = new MemoryFs();
      fs.files.set(PATH, text);
      const r = await readJsonWithRecovery(fs, PATH, opts());
      expect(r.ok).toBe(false);
    }
  });

  it("returns an io error when the file system throws", async () => {
    const fs = new MemoryFs();
    fs.failNext("readText", "session.json");
    const r = await readJsonWithRecovery(fs, PATH, opts());
    expect(!r.ok && r.error.kind).toBe("io");
  });
});

describe("writeJsonAtomic: overlapping saves", () => {
  it("runs saves of the same file one at a time and ends with the last one", async () => {
    const fs = new MemoryFs();
    const opts = { supportedVersion: 1, validate: (v: unknown) => ({ ok: true as const, value: v as { schemaVersion: number; n: number } }), keepBackups: 3 };
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) => writeJsonAtomic(fs, "C:\\data\\s.json", { schemaVersion: 1, n }, opts)),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    expect(JSON.parse(fs.files.get("C:\\data\\s.json") ?? "{}")).toMatchObject({ n: 5 });
    expect(fs.files.has("C:\\data\\s.json.tmp")).toBe(false);
    expect(JSON.parse(fs.files.get("C:\\data\\s.json.bak1") ?? "{}")).toMatchObject({ n: 4 });
  });
  it("lets later saves proceed after one fails", async () => {
    const fs = new MemoryFs();
    const opts = { supportedVersion: 1, validate: (v: unknown) => ({ ok: true as const, value: v as { schemaVersion: number; n: number } }), keepBackups: 1 };
    fs.failNext("writeTextSynced", ".tmp", 1);
    const first = writeJsonAtomic(fs, "C:\\data\\s.json", { schemaVersion: 1, n: 1 }, opts);
    const second = writeJsonAtomic(fs, "C:\\data\\s.json", { schemaVersion: 1, n: 2 }, opts);
    expect((await first).ok).toBe(false);
    expect((await second).ok).toBe(true);
    expect(JSON.parse(fs.files.get("C:\\data\\s.json") ?? "{}")).toMatchObject({ n: 2 });
  });
});
