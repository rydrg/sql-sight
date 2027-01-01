/**
 * Starts the built app and drives its real window through the DevTools protocol that
 * Electron already has, so no test browser or driver package is needed.
 *
 * The app gets its own data folder in the temp folder. It never sees the files of the person who runs the tests.
 */

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../../..");
const ELECTRON = createRequire(import.meta.url)("electron") as unknown as string;

/** Windows can need half a minute to start a program while the disk is busy. */
const START_MS = 60_000;
/** A connection that does not open in this time is tried again. */
const CONNECT_MS = 5_000;
/** A reply that does not come in this time fails the test, with the name of what was asked. */
const REPLY_MS = 30_000;

/** Fail with this message when the promise takes too long. */
async function within<T>(what: string, ms: number, promise: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_done, fail) => { timer = setTimeout(() => { fail(new Error(`No answer in ${String(ms)} ms: ${what}`)); }, ms); });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

export const sleep = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });

/** Wait until `check` gives something other than false, null or undefined. */
export async function until<T>(what: string, check: () => T | Promise<T>, timeoutMs = 10_000): Promise<NonNullable<T>> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await Promise.resolve().then(check).catch(() => null);
    if (value !== null && value !== undefined && value !== false) return value;
    if (Date.now() > end) throw new Error(`Waited too long for: ${what}`);
    await sleep(25);
  }
}

/** When a file was last written; 0 when it is not there. */
const writtenAt = (path: string): number => statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0;

interface Reply {
  readonly id?: number;
  readonly error?: { readonly message: string };
  readonly result?: { readonly result?: { readonly value?: unknown }; readonly exceptionDetails?: { readonly text: string; readonly exception?: { readonly description?: string } } };
}

/** One DevTools connection: to the page, or to the app's main process. */
class Session {
  private nextId = 1;
  /** Resolves when the other side is gone. */
  readonly closed: Promise<void>;
  private readonly waiting = new Map<number, { readonly done: (reply: Reply) => void; readonly fail: (error: Error) => void }>();

  private constructor(private readonly socket: WebSocket) {
    this.closed = new Promise((done) => { socket.addEventListener("close", () => { done(); }); });
    socket.addEventListener("message", (event) => {
      const reply = JSON.parse(String(event.data)) as Reply;
      if (reply.id === undefined) return;
      this.waiting.get(reply.id)?.done(reply);
      this.waiting.delete(reply.id);
    });
    socket.addEventListener("close", () => {
      for (const w of this.waiting.values()) w.fail(new Error("The app closed the connection."));
      this.waiting.clear();
    });
  }

  static async open(url: string): Promise<Session> {
    return until("a connection to the app", async () => {
      const socket = new WebSocket(url);
      try {
        await within("connect", CONNECT_MS, new Promise<void>((done, fail) => {
          socket.addEventListener("open", () => { done(); });
          socket.addEventListener("error", () => { fail(new Error("Could not connect to the app.")); });
        }));
      } catch (error) {
        socket.close();
        throw error;
      }
      return new Session(socket);
    }, START_MS);
  }

  async send(method: string, params: Readonly<Record<string, unknown>> = {}): Promise<Reply> {
    const id = this.nextId++;
    const reply = await within(`${method} ${JSON.stringify(params).slice(0, 200)}`, REPLY_MS, new Promise<Reply>((done, fail) => {
      this.waiting.set(id, { done, fail });
      this.socket.send(JSON.stringify({ id, method, params }));
    }));
    if (reply.error !== undefined) throw new Error(`${method}: ${reply.error.message}`);
    return reply;
  }

  async evaluate(expression: string): Promise<unknown> {
    const { result } = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true, includeCommandLineAPI: true });
    if (result?.exceptionDetails !== undefined) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result?.result?.value;
  }

  close(): void {
    this.socket.close();
  }
}

/** The folders of one test user. They stay between starts of the app, until `remove`. */
export class AppFolders {
  readonly root = mkdtempSync(join(tmpdir(), "sqlsight-app-test-"));
  readonly data = join(this.root, "data");
  /** A folder the app may read and write files in. */
  readonly files = join(this.root, "files");

  constructor() {
    for (const folder of [this.data, this.files]) mkdirSync(folder);
    this.write("settings.json", { schemaVersion: 1, pinnedFolders: [this.files], recentFiles: [], trustedFolders: [], autosaveFolder: null });
  }
  /** Write a JSON file in the data folder. */
  write(name: string, value: unknown): void {
    writeFileSync(join(this.data, name), JSON.stringify(value));
  }
  /** The next start opens this one file. */
  openAtStart(path: string): void {
    this.write("session.json", { schemaVersion: 1, activeTabId: "file-tab", tabs: [{ id: "file-tab", title: "file", filePath: path, environmentId: null }] });
  }
  remove(): void {
    rmSync(this.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

const KEYS = {
  a: ["KeyA", 65], c: ["KeyC", 67], e: ["KeyE", 69], g: ["KeyG", 71], m: ["KeyM", 77], z: ["KeyZ", 90], f: ["KeyF", 70], h: ["KeyH", 72], n: ["KeyN", 78], s: ["KeyS", 83], w: ["KeyW", 87],
  F3: ["F3", 114], Home: ["Home", 36], F5: ["F5", 116], F6: ["F6", 117], Escape: ["Escape", 27], Tab: ["Tab", 9], Enter: ["Enter", 13], Alt: ["AltLeft", 18], Delete: ["Delete", 46],
  ArrowLeft: ["ArrowLeft", 37], ArrowUp: ["ArrowUp", 38], ArrowRight: ["ArrowRight", 39], ArrowDown: ["ArrowDown", 40],
} as const;
const MODIFIERS = { none: 0, ctrl: 2, shift: 8, shiftCtrl: 10, alt: 1 } as const;

export class RunningApp {
  private constructor(
    private readonly page: Session,
    private readonly main: Session,
    private readonly exit: Promise<void>,
    private readonly kill: () => void,
    private readonly sessionFile: string,
  ) {}

  static async start(folders: AppFolders, keyHash?: string): Promise<RunningApp> {
    const env = { ...process.env };
    delete env["ELECTRON_RUN_AS_NODE"];
    const portFile = join(folders.data, "browser", "DevToolsActivePort");
    rmSync(portFile, { force: true });
    const sessionFile = join(folders.data, "session.json");
    const before = writtenAt(sessionFile);
    const child = spawn(
      ELECTRON,
      ["--inspect=127.0.0.1:0", "--remote-debugging-port=0", ...(keyHash === undefined ? [] : [`--ignore-certificate-errors-spki-list=${keyHash}`]), ROOT, `--data-dir=${folders.data}`],
      { env, stdio: ["ignore", "ignore", "pipe"] },
    );
    const exit = new Promise<void>((done) => { child.once("exit", () => { done(); }); });
    let output = "";
    child.stderr.on("data", (part: Buffer) => { output += part.toString("utf8"); });
    try {
      const mainUrl = await until("the main process", () => /Debugger listening on (ws:\S+)/.exec(output)?.[1], START_MS);
      const main = await Session.open(mainUrl);
      const port = await until("the window's port", () => readFileSync(portFile, "utf8").split("\n")[0] || null, START_MS);
      const pageUrl = await until("the window", async () => {
        const list = (await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(CONNECT_MS) })).json()) as readonly { readonly type: string; readonly url: string; readonly webSocketDebuggerUrl: string }[];
        return list.find((t) => t.type === "page" && t.url.startsWith("app://"))?.webSocketDebuggerUrl;
      }, START_MS);
      const page = await Session.open(pageUrl);
      // The page behaves as if it has the focus, also when another window is in front.
      await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
      const app = new RunningApp(page, main, exit, () => { child.kill(); }, sessionFile);
      await app.inMain("electron.BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false);");
      await app.ready(before);
      return app;
    } catch (error) {
      child.kill();
      throw error;
    }
  }

  /** The editor is on the screen and the tabs of the last session are back. The app writes the session file only after that. */
  private async ready(sessionBefore: number): Promise<void> {
    await this.see("document.querySelector('.monaco-editor .view-lines') !== null && window.sqlsight !== undefined", START_MS);
    await until("the restored tabs", () => writtenAt(this.sessionFile) !== sessionBefore, START_MS);
  }

  /** Run code in the page. */
  evaluate(expression: string): Promise<unknown> {
    return this.page.evaluate(expression);
  }
  /** Run code in the main process, where `electron` is Electron's own module. */
  inMain(body: string): Promise<unknown> {
    return this.main.evaluate(`(() => { const electron = require("electron"); ${body} })()`);
  }
  /** Wait until this is true in the page. */
  async see(expression: string, timeoutMs?: number): Promise<void> {
    await until(expression, async () => (await this.page.evaluate(expression)) === true, timeoutMs);
  }
  /** The text of the first element that matches, with single spaces. Empty when there is none. */
  async text(selector: string): Promise<string> {
    return String(await this.evaluate(`(document.querySelector(${JSON.stringify(selector)})?.innerText ?? "").replace(/\\s+/g, " ").trim()`));
  }
  /** Wait until an element's text contains this. */
  async seeText(selector: string, wanted: string, timeoutMs?: number): Promise<void> {
    const end = await until(`"${wanted}" in ${selector}`, async () => (await this.text(selector)).includes(wanted), timeoutMs).catch(async (error: unknown) => {
      throw new Error(`${String(error)}. It says: "${await this.text(selector)}"`);
    });
    if (!end) throw new Error("unreachable");
  }

  /** Click the first enabled button or menu item whose text or label starts with `name`. */
  async click(name: string, within = "body"): Promise<void> {
    await until(`the button "${name}"`, async () =>
      (await this.evaluate(`(() => {
        const wanted = ${JSON.stringify(name)};
        const all = [...document.querySelectorAll(${JSON.stringify(within)} + " :is(button, [role=menuitem], [role=menuitemcheckbox])")];
        const button = all.find((b) => !b.disabled && [b.innerText.trim(), b.getAttribute("aria-label") ?? ""].some((t) => t.startsWith(wanted)));
        button?.click();
        return button !== undefined;
      })()`)) === true);
  }

  async press(key: keyof typeof KEYS, modifier: keyof typeof MODIFIERS = "none"): Promise<void> {
    const [code, windowsVirtualKeyCode] = KEYS[key];
    const event = { key, code, windowsVirtualKeyCode, modifiers: MODIFIERS[modifier] };
    // A button is pressed only by an Enter that also types.
    await this.page.send("Input.dispatchKeyEvent", key === "Enter" && modifier === "none" ? { type: "keyDown", text: "\r", ...event } : { type: "rawKeyDown", ...event });
    await this.page.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
  }
  /** Type into whatever has the focus. */
  async insert(text: string): Promise<void> {
    await this.page.send("Input.insertText", { text });
  }

  private async editorText(): Promise<string> {
    return String(await this.evaluate("[...document.querySelectorAll('.view-line')].map((l) => l.innerText.replace(/\\u00a0/g, ' ')).join('\\n')"));
  }
  /** Replace the text of the editor and wait until it is on the screen. */
  async type(sql: string): Promise<void> {
    await this.evaluate("document.querySelector('.monaco-editor :is(textarea, .native-edit-context)').focus()");
    await this.press("a", "ctrl");
    await this.insert(sql);
    await this.seeEditorText(sql);
  }
  /** Wait until the editor shows exactly this. It paints on the next frame, which Windows delays for a window that is not in front. */
  async seeEditorText(wanted: string): Promise<void> {
    await until(`the text "${wanted}" in the editor`, async () => (await this.editorText()) === wanted);
  }

  /** Choose the environment of the tab. */
  async chooseEnvironment(name: string): Promise<void> {
    await until(`the environment "${name}"`, async () =>
      (await this.evaluate(`(() => {
        for (const select of document.querySelectorAll("select")) {
          const option = [...select.options].find((o) => o.text.includes(${JSON.stringify(name)}));
          if (option === undefined) continue;
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, option.value);
          select.dispatchEvent(new Event("change", { bubbles: true }));
          return true;
        }
        return false;
      })()`)) === true);
  }

  /** Add a Dev and a Prod environment on the fake server, then load the page again. */
  async addEnvironments(tenantUrl: string): Promise<void> {
    await this.evaluate(`(async () => {
      for (const type of ["dev", "prod"]) {
        const saved = await sqlsight.saveEnvironment({ environment: { name: type === "dev" ? "Fake Dev" : "Fake Prod", type, tenantUrl: ${JSON.stringify(tenantUrl)}, reportPath: "/Custom/Test/Report.xdo", username: "test.user", authMode: "password" } });
        if (!saved.ok) throw new Error(saved.error.message);
        const password = await sqlsight.setPassword({ environmentId: saved.value.environment.id, password: "Test-Only-Value-1" });
        if (!password.ok) throw new Error(password.error.message);
      }
    })()`);
    await this.reload();
  }
  /** Add a Dev environment with browser sign-in, then load the page again. */
  async addSsoEnvironment(name: string, tenantUrl: string, reportPath: string, authMode: "sso" | "basic" = "sso"): Promise<void> {
    await this.evaluate(`(async () => {
      const saved = await sqlsight.saveEnvironment({ environment: { name: ${JSON.stringify(name)}, type: "dev", tenantUrl: ${JSON.stringify(tenantUrl)}, reportPath: ${JSON.stringify(reportPath)}, username: ${JSON.stringify(authMode === "basic" ? "test.user" : "")}, authMode: ${JSON.stringify(authMode)} } });
      if (!saved.ok) throw new Error(saved.error.message);
      if (${String(authMode === "basic")}) await sqlsight.setPassword({ environmentId: saved.value.environment.id, password: "Test-Only-Value-1" });
    })()`);
    await this.reload();
  }
  /** Load the page again, as after a crash of the window. */
  async reload(): Promise<void> {
    const before = writtenAt(this.sessionFile);
    await this.page.send("Page.reload");
    await this.ready(before);
  }
  /** Remove every environment, and with it the test passwords in Credential Manager. */
  async removeEnvironments(): Promise<void> {
    const left = await this.evaluate(`(async () => {
      for (const e of (await sqlsight.listEnvironments({})).value.environments) await sqlsight.deleteEnvironment({ environmentId: e.id });
      return (await sqlsight.listEnvironments({})).value.environments.length;
    })()`);
    if (left !== 0) throw new Error("Test environments are left, with their passwords in Credential Manager.");
  }

  /** Close the window as its X button does. Resolves when the app has ended, or gives "open" when it is still there after `waitMs`. */
  async closeWindow(waitMs = 10_000): Promise<"ended" | "open"> {
    await this.inMain("electron.BrowserWindow.getAllWindows()[0].close();").catch(() => undefined);
    return this.ended(waitMs);
  }
  /** Close the window when a file has changes, and answer the question about it with this button. */
  async closeAndAnswer(button: string): Promise<"ended" | "open"> {
    await this.inMain("electron.BrowserWindow.getAllWindows()[0].close();");
    await this.seeText("[aria-modal=true] h2", "before you exit?");
    await this.click(button, "[aria-modal=true]");
    return this.ended();
  }
  /** Wait until the app has ended by itself, for example after File, Exit. */
  async ended(waitMs = 10_000): Promise<"ended" | "open"> {
    const outcome = await Promise.race([this.page.closed.then(() => "ended" as const), sleep(waitMs).then(() => "open" as const)]);
    if (outcome === "open") return "open";
    // Node keeps a process alive for as long as a debugger is connected to it.
    this.disconnect();
    await this.exit;
    return "ended";
  }
  /** End the app at once, as a crash does. */
  async stop(): Promise<void> {
    this.disconnect();
    this.kill();
    await this.exit;
  }
  private disconnect(): void {
    this.page.close();
    this.main.close();
  }
}
