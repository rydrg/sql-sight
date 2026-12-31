import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppFolders, RunningApp } from "./helpers/app";

let folders: AppFolders;
let app: RunningApp;

beforeAll(async () => {
  folders = new AppFolders();
  app = await RunningApp.start(folders);
});
afterAll(async () => {
  await app.stop();
  folders.remove();
});

const CARD = "document.querySelector('.search-card')";
const IN_EDITOR = "document.activeElement?.closest('.monaco-editor') != null";
/** The field with the focus, by its label. */
const IN_FIELD = (label: string): string => `document.activeElement?.closest('.search-card') != null && document.activeElement?.labels?.[0]?.innerText === ${JSON.stringify(label)}`;
const TAB = `${CARD}?.querySelector('[role=tab][aria-selected=true]')?.innerText`;
const badge = (text: string): Promise<void> => app.see(`document.querySelector('.search-badge')?.innerText === ${JSON.stringify(text)}`);
const status = (text: string): Promise<void> => app.see(`document.querySelector('.search-status')?.innerText === ${JSON.stringify(text)}`);
const marks = (count: number): Promise<void> => app.see(`document.querySelectorAll('.view-lines .search-mark').length === ${String(count)}`);
const focus = (label: string): Promise<unknown> => app.evaluate(`[...document.querySelectorAll('.search-card label')].find((l) => l.innerText === ${JSON.stringify(label)}).control.focus()`);
const option = (label: string): Promise<unknown> => app.evaluate(`[...document.querySelectorAll('.search-card label')].find((l) => l.innerText === ${JSON.stringify(label)}).control.click()`);
/** Type a new text to find. */
async function find(text: string): Promise<void> {
  await focus("Find:");
  await app.press("a", "ctrl");
  await app.insert(text);
}

beforeEach(async () => {
  await app.type("select one, One, someone from dual");
});

describe("Find", () => {
  it("opens with Ctrl+F, goes from match to match, and gives the focus back on Escape", async () => {
    await app.press("f", "ctrl");
    await app.see(IN_FIELD("Find:"));
    await app.insert("one");
    await badge("3 found");
    await app.press("Enter");
    await badge("1 of 3");
    await app.press("F3");
    await badge("2 of 3");
    await app.press("F3", "shift");
    await badge("1 of 3");
    await app.click("Count", ".search-card");
    await status("Count: 3 occurrences found.");
    await app.press("Escape");
    await app.see(`${CARD} === null && ${IN_EDITOR}`);
  });
  it("uses the options, and stops at the end when it may not go around", async () => {
    await app.press("f", "ctrl");
    await find("one");
    await option("Match case");
    await badge("2 found");
    await option("Match whole word");
    await badge("1 found");
    await focus("Find:");
    // The cursor is at the end of the text, so the first step goes around.
    await app.press("Enter");
    await badge("1 of 1");
    await option("Wrap around");
    await focus("Find:");
    await app.press("Enter");
    await status("Reached end of document.");
    await find("nothing");
    await app.press("Enter");
    await status("No matches found.");
    for (const label of ["Match case", "Match whole word", "Wrap around"]) await option(label);
    await app.press("Escape");
  });
  it("goes on with F3 when the card is closed, and takes over the selection", async () => {
    await app.press("f", "ctrl");
    await find("one");
    await app.press("Escape");
    await app.press("F3");
    await app.press("f", "ctrl");
    await badge("1 of 3");
    await app.press("Escape");
    await app.type("select abc from dual");
    await app.press("a", "ctrl");
    await app.press("f", "ctrl");
    await app.see("document.activeElement?.value === 'select abc from dual'");
    await app.press("Escape");
  });
});

describe("Replace", () => {
  it("replaces one match at a time, then all in one undo step", async () => {
    await app.press("h", "ctrl");
    await app.see(`${TAB} === "Replace" && ${IN_FIELD("Find:")}`);
    await find("one");
    await focus("Replace with:");
    await app.press("a", "ctrl");
    // It contains the text to find, so a wrong next step would replace it again.
    await app.insert("one1");
    const action = (name: string): Promise<unknown> => app.evaluate(`[...document.querySelectorAll('.search-actions button')].find((b) => b.innerText === ${JSON.stringify(name)}).click()`);
    await action("Replace");
    await badge("1 of 3");
    await action("Replace");
    await app.seeEditorText("select one1, One, someone from dual");
    await status("Replaced 1 occurrence.");
    await badge("2 of 3");
    await action("Replace All");
    await status("Replaced 3 occurrences.");
    await app.seeEditorText("select one11, one1, someone1 from dual");
    await app.press("Escape");
    await app.press("z", "ctrl");
    await app.seeEditorText("select one1, One, someone from dual");
  });
});

describe("Mark", () => {
  it("keeps its marks in each tab: when the card closes, while text changes, and after a visit to Settings", async () => {
    await app.press("m", "ctrl");
    await app.see(`${TAB} === "Mark" && ${IN_FIELD("Find:")}`);
    await find("one");
    await app.press("Enter");
    await status("Marked 3 occurrences.");
    await marks(3);
    await app.press("Escape");
    await marks(3);

    await app.press("n", "ctrl");
    await marks(0);
    await app.click("Untitled-1", ".tabstrip");
    await marks(3);
    await app.click("Settings", ".rail");
    await app.see("document.querySelector('.settings') !== null");
    await app.click("Code", ".rail");
    await marks(3);
    await app.insert("x ");
    await marks(3);

    await app.click("Edit");
    await app.click("Mark");
    await app.see(`${TAB} === "Mark"`);
    await app.click("Clear All Marks", ".search-card");
    await status("All marks cleared.");
    await marks(0);
    await app.press("Escape");
  });
});

describe("the card", () => {
  it("moves by its top row, but not out of the editor", async () => {
    await app.press("f", "ctrl");
    await app.see(`${CARD} !== null`);
    await app.evaluate(`(() => {
      const head = document.querySelector('.search-head');
      const at = head.getBoundingClientRect();
      // Not the place on the screen: the card still moves there while it comes in.
      const before = [head.parentElement.offsetLeft, head.parentElement.offsetTop];
      const send = (type, x, y) => head.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: y }));
      head.setPointerCapture = () => undefined;
      send("pointerdown", at.right - 60, at.top + 5);
      send("pointermove", at.right - 160, at.top + 25);
      window.moved = before;
    })()`);
    await app.see(`Math.abs(window.moved[0] - ${CARD}.offsetLeft - 100) < 2 && Math.abs(${CARD}.offsetTop - window.moved[1] - 20) < 2`);
    await app.evaluate(`document.querySelector('.search-head').dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: -5000, clientY: -5000 }))`);
    await app.see(`${CARD}.offsetLeft === 0 && ${CARD}.offsetTop === 0`);
    expect(await app.evaluate(`document.querySelector('.find-widget')`)).toBeNull();
    await app.press("Escape");
  });
});
