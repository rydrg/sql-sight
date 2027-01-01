import { describe, expect, it } from "vitest";
import type { MemoryFs } from "../../helpers/memoryFs";
import { setup, run } from "../../helpers/handlers";

describe("session", () => {
  const session = { schemaVersion: 1 as const, activeTabId: "t1", tabs: [{ id: "t1", title: "Query 1", filePath: null, environmentId: "env-dev" }] };
  it("returns null when none is saved, then round-trips", async () => {
    const s = setup();
    expect(await s.handlers.getSession({})).toEqual({ ok: true, value: null });
    expect((await s.handlers.saveSession({ session })).ok).toBe(true);
    expect(await s.handlers.getSession({})).toEqual({ ok: true, value: session });
  });
  it("recovers from a damaged session file", async () => {
    const s = setup();
    await s.handlers.saveSession({ session });
    await s.handlers.saveSession({ session: { ...session, activeTabId: null } });
    s.files.files.set("C:\\data\\session.json", "{broken");
    const r = await s.handlers.getSession({});
    expect(r.ok && r.value?.activeTabId).toBe("t1");
  });
  it("reports an unreadable session in plain words", async () => {
    const s = setup();
    s.files.files.set("C:\\data\\session.json", "{broken");
    expect(await s.handlers.getSession({})).toMatchObject({ ok: false, error: { kind: "session" } });
  });
  it("writes no query text or rows into the session file", async () => {
    const s = setup();
    await s.handlers.runQuery(run);
    await s.handlers.saveSession({ session });
    const text = s.files.files.get("C:\\data\\session.json") ?? "";
    expect(text).not.toMatch(/select|rows/i);
  });
});

describe("autosave", () => {
  it("writes, reads and clears a tab's copy", async () => {
    const s = setup();
    expect(await s.handlers.readAutosave({ docId: "t1", kind: "untitled" })).toEqual({ ok: true, value: { text: null, fileChanged: false } });
    expect(await s.handlers.writeAutosave({ docId: "t1", kind: "untitled", text: "select 1 from dual" })).toEqual({ ok: true, value: null });
    expect(await s.handlers.readAutosave({ docId: "t1", kind: "untitled" })).toEqual({ ok: true, value: { text: "select 1 from dual", fileChanged: false } });
    expect(await s.handlers.clearAutosave({ docId: "t1" })).toEqual({ ok: true, value: null });
    expect(await s.handlers.readAutosave({ docId: "t1", kind: "untitled" })).toEqual({ ok: true, value: { text: null, fileChanged: false } });
  });
  it("reports a failed write generically", async () => {
    const s = setup();
    s.files.failNext("writeTextSynced", "t1.sql", 1);
    const r = await s.handlers.writeAutosave({ docId: "t1", kind: "edit", text: "secret text" });
    expect(r).toMatchObject({ ok: false, error: { kind: "io" } });
    expect(JSON.stringify(r)).not.toContain("secret text");
  });
});

describe("edits kept while the app was closed", () => {
  const path = "C:\\q\\a.sql";
  const read = { docId: "t1", kind: "edit" as const };
  /** Edits to a file are autosaved, then the app starts again on the same disk. */
  async function restarted(change: (files: MemoryFs) => void) {
    const first = setup();
    first.files.externalWrite(path, "first");
    await first.handlers.readFile({ path });
    await first.handlers.writeAutosave({ ...read, text: "my edits", filePath: path });
    change(first.files);
    const second = setup({ files: first.files });
    const file = await second.handlers.readFile({ path });
    return { s: second, file, copy: await second.handlers.readAutosave(read) };
  }
  it("says nothing when the file is the same", async () => {
    const { s, copy } = await restarted(() => undefined);
    expect(copy).toEqual({ ok: true, value: { text: "my edits", fileChanged: false } });
    expect(await s.handlers.saveFile({ path, text: "my edits" })).toMatchObject({ ok: true });
  });
  it("says so when another program changed the file, and Save then refuses to replace it unasked", async () => {
    const { s, copy } = await restarted((files) => { files.externalWrite(path, "theirs"); });
    expect(copy).toEqual({ ok: true, value: { text: "my edits", fileChanged: true } });
    expect(await s.handlers.checkFiles({ paths: [path] })).toEqual({ ok: true, value: { states: [{ path, state: "modified" }] } });
    expect(await s.handlers.saveFile({ path, text: "my edits" })).toMatchObject({ ok: false, error: { kind: "external_change" } });
    expect(s.files.files.get(path)).toBe("theirs");
  });
  it("still says so at the start after that, when more was typed in between", async () => {
    const { s } = await restarted((files) => { files.externalWrite(path, "theirs"); });
    await s.handlers.writeAutosave({ ...read, text: "my edits, more", filePath: path });
    const third = setup({ files: s.files });
    await third.handlers.readFile({ path });
    expect(await third.handlers.readAutosave(read)).toEqual({ ok: true, value: { text: "my edits, more", fileChanged: true } });
  });
  it("says nothing when the file now holds the same text as the copy", async () => {
    const { copy } = await restarted((files) => { files.externalWrite(path, "my edits"); });
    expect(copy).toMatchObject({ value: { fileChanged: false } });
  });
  it("ignores a damaged record and one that names a file outside the allowed folders", async () => {
    const record = "C:\\data\\autosave\\edits\\t1.base.json";
    const damaged = await restarted((files) => { files.externalWrite(path, "theirs"); files.externalWrite(record, "{broken"); });
    expect(damaged.copy).toMatchObject({ value: { text: "my edits", fileChanged: false } });
    const outside = await restarted((files) => {
      files.externalWrite("C:\\Secrets\\a.sql", "secret");
      files.externalWrite(record, JSON.stringify({ schemaVersion: 1, path: "C:\\Secrets\\a.sql", file: null }));
    });
    expect(outside.copy).toMatchObject({ value: { fileChanged: false } });
  });
  it("lists the copies with their files, and reports a folder that cannot be read", async () => {
    const { s } = await restarted(() => undefined);
    await s.handlers.writeAutosave({ docId: "t2", kind: "untitled", text: "select 2" });
    expect(await s.handlers.listAutosaves({})).toEqual({ ok: true, value: { copies: [{ docId: "t1", kind: "edit", path }, { docId: "t2", kind: "untitled", path: null }] } });
    s.files.listDir = () => Promise.reject(new Error("EACCES C:\\secret"));
    const failed = await s.handlers.listAutosaves({});
    expect(failed).toMatchObject({ ok: false, error: { kind: "io" } });
    expect(JSON.stringify(failed)).not.toContain("secret");
  });
});

describe("keeping my version", () => {
  const path = "C:\\q\\a.sql";
  const check = async (s: ReturnType<typeof setup>) => {
    const r = await s.handlers.checkFiles({ paths: [path] });
    return r.ok ? r.value.states[0]?.state : r.error.kind;
  };
  async function changed() {
    const s = setup();
    s.files.externalWrite(path, "first");
    await s.handlers.readFile({ path });
    s.files.externalWrite(path, "theirs");
    return s;
  }
  it("accepts the changed file, saves without a question, and reports the next change", async () => {
    const s = await changed();
    expect(await check(s)).toBe("modified");
    expect(await s.handlers.acceptFile({ path })).toEqual({ ok: true, value: null });
    expect(await check(s)).toBe("unchanged");
    s.files.externalWrite(path, "theirs again");
    expect(await check(s)).toBe("modified");
    expect(await s.handlers.saveFile({ path, text: "mine" })).toMatchObject({ ok: false, error: { kind: "external_change" } });
    await s.handlers.acceptFile({ path });
    expect(await s.handlers.saveFile({ path, text: "mine" })).toMatchObject({ ok: true });
    expect(s.files.files.get(path)).toBe("mine");
  });
  it("accepts a deleted file, and reports it when it comes back", async () => {
    const s = await changed();
    s.files.files.delete(path);
    expect(await check(s)).toBe("deleted");
    await s.handlers.acceptFile({ path });
    expect(await check(s)).toBe("unchanged");
    s.files.externalWrite(path, "back again");
    expect(await check(s)).toBe("modified");
  });
  it("does not ask again at the next start", async () => {
    const s = await changed();
    await s.handlers.acceptFile({ path });
    await s.handlers.writeAutosave({ docId: "t1", kind: "edit", text: "mine", filePath: path });
    const next = setup({ files: s.files });
    await next.handlers.readFile({ path });
    expect(await next.handlers.readAutosave({ docId: "t1", kind: "edit" })).toEqual({ ok: true, value: { text: "mine", fileChanged: false } });
  });
  it("is refused for a file that was never read and for one outside the allowed folders", async () => {
    const s = setup();
    s.files.externalWrite(path, "precious");
    expect(await s.handlers.acceptFile({ path })).toMatchObject({ ok: false, error: { kind: "not_read" } });
    expect(await s.handlers.saveFile({ path, text: "mine" })).toMatchObject({ ok: false, error: { kind: "not_read" } });
    expect(await s.handlers.acceptFile({ path: "C:\\Secrets\\a.sql" })).toMatchObject({ ok: false, error: { kind: "not_allowed" } });
  });
  it("changes nothing when the file cannot be checked", async () => {
    const s = await changed();
    const stat = s.files.stat.bind(s.files);
    s.files.stat = () => Promise.reject(new Error("EACCES C:\\q"));
    expect(await s.handlers.acceptFile({ path })).toMatchObject({ ok: false, error: { kind: "io" } });
    s.files.stat = stat;
    expect(await check(s)).toBe("modified");
  });
});

describe("closing", () => {
  it("passes the window's answer on", async () => {
    const s = setup();
    expect(await s.handlers.readyToClose({ answer: "failed" })).toEqual({ ok: true, value: null });
    expect(s.closeAnswers).toEqual(["failed"]);
  });
});
