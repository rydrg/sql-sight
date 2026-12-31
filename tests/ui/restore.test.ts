import { describe, expect, it } from "vitest";
import type { AutosaveCopyInfo, IpcApi } from "../../src/core/ipc/contracts";
import { findLeftovers, openLeftovers, restoreTabs } from "../../src/ui/logic/restore";

const no = (kind: string) => ({ ok: false as const, error: { kind, message: "no" } });
type Copy = { text: string; fileChanged?: boolean } | "broken";

function fakeClient(disk: { files?: Record<string, string>; copies?: Record<string, Copy>; list?: AutosaveCopyInfo[] | "broken" }) {
  const order: string[] = [];
  const client: Pick<IpcApi, "readFile" | "readAutosave" | "listAutosaves"> = {
    readFile: ({ path }) => {
      order.push(`file ${path}`);
      const text = disk.files?.[path];
      return Promise.resolve(text === undefined ? no("not_found") : text === "locked" ? no("io") : { ok: true, value: { text } });
    },
    readAutosave: ({ docId, kind }) => {
      order.push(`copy ${docId}`);
      const copy = disk.copies?.[`${kind}:${docId}`];
      if (copy === "broken") return Promise.resolve(no("io"));
      return Promise.resolve({ ok: true, value: { text: copy?.text ?? null, fileChanged: copy?.fileChanged ?? false } });
    },
    listAutosaves: () => Promise.resolve(disk.list === "broken" ? no("io") : { ok: true, value: { copies: disk.list ?? [] } }),
  };
  return { client, order };
}
const A = "C:\\q\\a.sql";
const fileTab = { id: "f", title: "a.sql", filePath: A, environmentId: "e1" };
const untitledTab = { id: "u", title: "Untitled-1", filePath: null, environmentId: null };
const newId = (): string => "fresh";

describe("restoreTabs", () => {
  it("brings back files and unsaved text, reading each file before its copy", async () => {
    const { client, order } = fakeClient({ files: { [A]: "disk" }, copies: { "untitled:u": { text: "typed" } } });
    const r = await restoreTabs(client, [fileTab, untitledTab], newId);
    expect(r.docs.map((d) => [d.id, d.text, d.tab.status])).toEqual([["f", "disk", "clean"], ["u", "typed", "dirty"]]);
    expect(r.problems).toEqual([]);
    expect([...r.withCopy]).toEqual(["u"]);
    expect(order.indexOf(`file ${A}`)).toBeLessThan(order.indexOf("copy f"));
  });
  it("flags unsaved text whose file changed while the app was closed", async () => {
    const { client } = fakeClient({ files: { [A]: "theirs" }, copies: { "edit:f": { text: "mine", fileChanged: true } } });
    const [doc] = (await restoreTabs(client, [fileTab], newId)).docs;
    expect(doc).toMatchObject({ text: "mine", tab: { status: "external_modified", hasUnsavedEdits: true } });
  });
  it("tells a file that is gone from a file that cannot be read", async () => {
    const gone = await restoreTabs(fakeClient({}).client, [fileTab], newId);
    expect(gone.docs[0]?.tab.status).toBe("external_deleted");
    const locked = await restoreTabs(fakeClient({ files: { [A]: "locked" } }).client, [fileTab], newId);
    expect(locked.docs[0]).toMatchObject({ text: "", tab: { status: "unreadable", hasUnsavedEdits: false } });
  });
  it("opens no empty tab in place of unsaved text that cannot be read, and says so", async () => {
    const r = await restoreTabs(fakeClient({ copies: { "untitled:u": "broken" } }).client, [untitledTab], newId);
    expect(r.docs).toEqual([]);
    expect(r.problems).toEqual(['SQL Sight could not read the unsaved text of "Untitled-1". The copy stays on the disk.']);
  });
  it("opens the file under a new ID when its copy cannot be read, so new edits do not replace the copy", async () => {
    const r = await restoreTabs(fakeClient({ files: { [A]: "disk" }, copies: { "edit:f": "broken" } }).client, [fileTab], newId);
    expect(r.docs.map((d) => [d.id, d.text])).toEqual([["fresh", "disk"]]);
    expect(r.problems).toHaveLength(1);
    expect(r.withCopy.size).toBe(0);
  });
});

describe("leftover copies", () => {
  const list: AutosaveCopyInfo[] = [{ docId: "f", kind: "edit", path: A }, { docId: "u", kind: "untitled", path: null }, { docId: "x", kind: "edit", path: null }];
  const copies = { "edit:f": { text: "mine", fileChanged: true }, "untitled:u": { text: "typed" }, "edit:x": { text: "orphan" } };
  it("are the copies that no open tab uses, one for each tab", async () => {
    const { client } = fakeClient({ list: [...list, { docId: "x", kind: "untitled", path: null }] });
    expect((await findLeftovers(client, new Set(["u"]))).map((c) => [c.docId, c.kind])).toEqual([["f", "edit"], ["x", "edit"]]);
    expect(await findLeftovers(fakeClient({ list: "broken" }).client, new Set())).toEqual([]);
  });
  it("open with their file when it is known, else as Untitled tabs", async () => {
    const { client } = fakeClient({ files: { [A]: "disk" }, copies });
    const r = await openLeftovers(client, list, [], newId);
    expect(r.docs.map((d) => [d.id, d.filePath, d.text, d.tab.status])).toEqual([["f", A, "mine", "external_modified"], ["u", null, "typed", "dirty"], ["x", null, "orphan", "dirty"]]);
    expect(r.withCopy.size).toBe(3);
  });
  it("do not open a file twice", async () => {
    const { client } = fakeClient({ files: { [A]: "disk" }, copies });
    const { docs } = await restoreTabs(client, [{ ...fileTab, id: "open", filePath: A.toUpperCase() }], newId);
    const r = await openLeftovers(client, list.slice(0, 1), docs, newId);
    expect(r.docs.map((d) => [d.filePath, d.text])).toEqual([[null, "mine"]]);
  });
  it("are reported, not opened empty, when they cannot be read or are gone", async () => {
    const { client } = fakeClient({ files: { [A]: "disk" }, copies: { "edit:f": "broken", "untitled:u": "broken" } });
    const r = await openLeftovers(client, list, [], newId);
    expect(r.docs).toEqual([]);
    expect(r.problems).toHaveLength(2);
  });
  it("stop at the number of tabs a session can hold", async () => {
    const many = Array.from({ length: 105 }, (_, i): AutosaveCopyInfo => ({ docId: `d${String(i)}`, kind: "untitled", path: null }));
    const { client } = fakeClient({ copies: Object.fromEntries(many.map((c) => [`untitled:${c.docId}`, { text: "x" }])) });
    expect((await openLeftovers(client, many, [], newId)).docs).toHaveLength(100);
  });
});
