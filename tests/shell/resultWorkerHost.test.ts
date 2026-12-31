import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { createResultWork } from "../../src/shell/resultWorkerHost";
import type { WorkerJob } from "../../src/shell/resultWorkerHost";
import { ResultStore } from "../../src/shell/resultStore";

class FakeWorker extends EventEmitter {
  ended = false;
  terminate(): Promise<number> {
    this.ended = true;
    this.emit("exit", 1);
    return Promise.resolve(1);
  }
}
function setup() {
  const workers: FakeWorker[] = [];
  const jobs: WorkerJob[] = [];
  const work = createResultWork((job) => {
    jobs.push(job);
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  return { work, workers, jobs };
}
const reply = { status: 200, body: "<x/>" };

describe("the worker thread", () => {
  it("gets the job and gives its answer", async () => {
    const s = setup();
    const answer = { ok: true, value: { bytes: new Uint8Array(1), rowCount: 1, truncated: false } };
    const read = s.work.read(reply, 5);
    s.workers[0]?.emit("message", answer);
    expect(await read).toBe(answer);
    expect(s.jobs).toEqual([{ kind: "read", response: reply, maxRows: 5 }]);
  });
  it("is ended at once by Stop", async () => {
    const s = setup();
    const stop = new AbortController();
    const read = s.work.read(reply, 5, stop.signal);
    stop.abort();
    expect(await read).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    expect(s.workers[0]?.ended).toBe(true);
    expect(await s.work.read(reply, 5, stop.signal)).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    expect(s.workers).toHaveLength(1);
  });
  it.each(["error", "exit"])("becomes a typed failure on %s, without the text of the error", async (event) => {
    const s = setup();
    const read = s.work.read(reply, 5);
    s.workers[0]?.emit(event, new Error("secret row"));
    const answer = await read;
    expect(answer).toMatchObject({ ok: false, error: { kind: "too_large" } });
    expect(JSON.stringify(answer)).not.toContain("secret");
    const built = s.work.buildExport({ bytes: new Uint8Array(1), format: "csv", bom: true });
    s.workers[1]?.emit(event, new Error("secret row"));
    expect(await built).toMatchObject({ ok: false, code: "export_failed" });
  });
  it("becomes a typed failure when it cannot start", async () => {
    const work = createResultWork(() => { throw new Error("no thread"); });
    expect(await work.read(reply, 5)).toMatchObject({ ok: false, error: { kind: "too_large" } });
  });
});

describe("ResultStore", () => {
  const environment = { id: "e", name: "Dev", type: "dev" as const };
  const item = (size: number) => ({ result: { bytes: new Uint8Array(size), rowCount: 1, truncated: false }, environment });
  it("drops the results that were not used for the longest time, above the memory limit", () => {
    const store = new ResultStore(100);
    expect(store.put("a", "1", item(40))).toEqual([]);
    expect(store.put("b", "2", item(40))).toEqual([]);
    store.get("1");
    expect(store.put("c", "3", item(40))).toEqual(["2"]);
    expect([store.get("1"), store.get("2"), store.get("3")].map((s) => s !== undefined)).toEqual([true, false, true]);
  });
  it("keeps the newest result, also when it alone is above the limit", () => {
    const store = new ResultStore(100);
    store.put("a", "1", item(40));
    expect(store.put("b", "2", item(400))).toEqual(["1"]);
    expect(store.get("2")).toBeDefined();
  });
  it("does not report the older result of the same tab", () => {
    const store = new ResultStore(100);
    store.put("a", "1", item(90));
    expect(store.put("a", "2", item(90))).toEqual([]);
    expect(store.get("1")).toBeUndefined();
    store.dropTab("a");
    expect(store.get("2")).toBeUndefined();
  });
});
