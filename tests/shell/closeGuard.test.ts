import { describe, expect, it } from "vitest";
import { CLOSE_SAVE_TIMEOUT_MS, createCloseGuard } from "../../src/shell/closeGuard";

function setup(answer: () => Promise<boolean> = () => Promise.resolve(false)) {
  const log: string[] = [];
  const timers: (() => void)[] = [];
  const delays: number[] = [];
  const guard = createCloseGuard({
    requestSave: () => { log.push("save"); },
    confirmLoss: () => { log.push("ask"); return answer(); },
    close: () => { log.push("close"); },
    startTimer: (run, ms) => {
      delays.push(ms);
      let on = true;
      timers.push(() => { if (on) run(); });
      return () => { on = false; };
    },
  });
  return { guard, log, delays, timeUp: () => { timers.at(-1)?.(); } };
}
const settle = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

describe("close guard", () => {
  it("keeps the window open until the text is saved, then closes it without asking", () => {
    const s = setup();
    expect(s.guard.closing()).toBe(false);
    expect(s.log).toEqual(["save"]);
    expect(s.delays).toEqual([CLOSE_SAVE_TIMEOUT_MS]);
    s.guard.answered("saved");
    expect(s.log).toEqual(["save", "close"]);
    // Closing for real raises the close event again.
    expect(s.guard.closing()).toBe(true);
    s.timeUp();
    expect(s.log).toEqual(["save", "close"]);
  });
  it("asks for the save once when the person clicks close again and again", () => {
    const s = setup();
    s.guard.closing();
    expect(s.guard.closing()).toBe(false);
    expect(s.log).toEqual(["save"]);
  });
  it("asks the person when the text could not be saved, and stays open on no", async () => {
    const s = setup();
    s.guard.closing();
    s.guard.answered("failed");
    await settle();
    expect(s.log).toEqual(["save", "ask"]);
    // The next close starts again from the beginning.
    expect(s.guard.closing()).toBe(false);
    s.guard.answered("saved");
    expect(s.log).toEqual(["save", "ask", "save", "close"]);
  });
  it("closes when the person accepts the loss", async () => {
    const s = setup(() => Promise.resolve(true));
    s.guard.closing();
    s.guard.answered("failed");
    await settle();
    expect(s.log).toEqual(["save", "ask", "close"]);
  });
  it("gives the person all the time they want for the question about files", () => {
    const s = setup();
    s.guard.closing();
    s.guard.answered("waiting");
    s.timeUp();
    // Another click on X does not start again.
    expect(s.guard.closing()).toBe(false);
    expect(s.log).toEqual(["save"]);
    s.guard.answered("saved");
    expect(s.log).toEqual(["save", "close"]);
  });
  it("stays open when the person cancels, and asks again at the next close", () => {
    const s = setup();
    s.guard.closing();
    s.guard.answered("waiting");
    s.guard.answered("cancelled");
    s.guard.answered("saved");
    expect(s.log).toEqual(["save"]);
    expect(s.guard.closing()).toBe(false);
    expect(s.log).toEqual(["save", "save"]);
  });
  it("asks about lost text when the save after the question fails, and closes when the page is gone", async () => {
    const s = setup();
    s.guard.closing();
    s.guard.answered("waiting");
    s.guard.answered("failed");
    await settle();
    expect(s.log).toEqual(["save", "ask"]);
    s.guard.closing();
    s.guard.answered("waiting");
    s.guard.pageGone();
    expect(s.log).toEqual(["save", "ask", "save", "close"]);
  });
  it("asks the person when no answer comes in time, and ignores a late answer", async () => {
    const s = setup();
    s.guard.closing();
    s.timeUp();
    s.guard.answered("saved");
    await settle();
    expect(s.log).toEqual(["save", "ask"]);
  });
  it("stays open when the question itself fails", async () => {
    const s = setup(() => Promise.reject(new Error("no dialog")));
    s.guard.closing();
    s.guard.answered("failed");
    await settle();
    expect(s.log).toEqual(["save", "ask"]);
  });
  it("ignores an answer nobody asked for", () => {
    const s = setup();
    s.guard.answered("saved");
    expect(s.log).toEqual([]);
    expect(s.guard.closing()).toBe(false);
  });
  it("never traps the person in a crashed window", () => {
    const waiting = setup();
    waiting.guard.closing();
    waiting.guard.pageGone();
    expect(waiting.log).toEqual(["save", "close"]);
    const crashed = setup();
    crashed.guard.pageGone();
    expect(crashed.guard.closing()).toBe(true);
  });
});
