import { describe, expect, it } from "vitest";
import { createFolderWatcher, MAX_WATCHED_FOLDERS } from "../../src/shell/folderWatcher";
import type { WatchFolder } from "../../src/shell/folderWatcher";

/** A manual clock and a fake `fs.watch`, so timing and events are exact. */
function setup(over: { throwFor?: string } = {}) {
  const handles: { folder: string; event: () => void; error: () => void; closed: boolean }[] = [];
  const watch: WatchFolder = (folder, event, error) => {
    if (over.throwFor !== undefined && folder === over.throwFor) throw new Error("EPERM");
    const entry = { folder, event, error, closed: false };
    handles.push(entry);
    return { close: () => { entry.closed = true; } };
  };
  const timers = new Map<number, () => void>();
  let nextTimer = 0;
  let calls = 0;
  const watcher = createFolderWatcher(watch, () => { calls += 1; }, {
    quietMs: 100,
    setTimer: ((fn: () => void) => { timers.set(++nextTimer, fn); return nextTimer; }) as unknown as typeof setTimeout,
    clearTimer: ((id: number) => { timers.delete(id); }) as unknown as typeof clearTimeout,
  });
  const fire = (): void => { for (const [id, fn] of [...timers]) { timers.delete(id); fn(); } };
  return { watcher, handles, fire, calls: () => calls, pendingTimers: () => timers.size };
}

describe("folder watcher", () => {
  it("reports a burst of events once, after things go quiet", () => {
    const s = setup();
    s.watcher.watchFolder("C:\\q");
    const h = s.handles[0];
    h?.event(); h?.event(); h?.event();
    expect(s.calls()).toBe(0);
    expect(s.pendingTimers()).toBe(1);
    s.fire();
    expect(s.calls()).toBe(1);
  });
  it("reports again for a later change", () => {
    const s = setup();
    s.watcher.watchFolder("C:\\q");
    s.handles[0]?.event(); s.fire();
    s.handles[0]?.event(); s.fire();
    expect(s.calls()).toBe(2);
  });
  it("watches each folder once, ignoring case, and several folders together", () => {
    const s = setup();
    s.watcher.watchFolder("C:\\q"); s.watcher.watchFolder("c:\\Q"); s.watcher.watchFolder("D:\\other");
    expect(s.handles.map((h) => h.folder)).toEqual(["C:\\q", "D:\\other"]);
  });
  it("stops adding folders at the limit", () => {
    const s = setup();
    for (let i = 0; i < MAX_WATCHED_FOLDERS + 5; i += 1) s.watcher.watchFolder(`C:\\f${String(i)}`);
    expect(s.handles).toHaveLength(MAX_WATCHED_FOLDERS);
  });
  it("skips a folder that cannot be watched, without throwing, and keeps the rest", () => {
    const s = setup({ throwFor: "C:\\bad" });
    expect(() => { s.watcher.watchFolder("C:\\bad"); }).not.toThrow();
    s.watcher.watchFolder("C:\\good");
    expect(s.handles.map((h) => h.folder)).toEqual(["C:\\good"]);
  });
  it("on a watcher error, closes it, signals once, and lets the folder be watched again", () => {
    const s = setup();
    s.watcher.watchFolder("C:\\q");
    s.handles[0]?.error();
    expect(s.handles[0]?.closed).toBe(true);
    s.fire();
    expect(s.calls()).toBe(1);
    s.watcher.watchFolder("C:\\q");
    expect(s.handles).toHaveLength(2);
  });
  it("after close, closes every watcher, drops a pending signal and ignores new work", () => {
    const s = setup();
    s.watcher.watchFolder("C:\\q");
    s.handles[0]?.event();
    s.watcher.close();
    expect(s.handles[0]?.closed).toBe(true);
    s.fire();
    expect(s.calls()).toBe(0);
    s.watcher.watchFolder("C:\\other");
    expect(s.handles).toHaveLength(1);
  });
});
