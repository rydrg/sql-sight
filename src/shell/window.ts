/**
 * The main window and the page it loads. Everything here narrows what web content
 * can do: isolated world, sandbox, no Node, a strict content security policy, no
 * pop-ups, no navigation away from the app page, no permission prompts, no menu.
 */

import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { BrowserWindow, Menu, net, protocol, session } from "electron";
import { DEFAULT_WINDOW, MIN_WINDOW } from "../core/window/bounds";
import type { Rectangle } from "../core/window/bounds";
import { joinWithin, normalizeWindowsPath } from "../core/path/windowsPath";

export const APP_SCHEME = "app";
export const APP_PAGE_URL = `${APP_SCHEME}://local/index.html`;

/** No remote scripts and no eval. Monaco needs inline styles, blob workers and data: fonts. */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "worker-src 'self' blob:",
  "font-src 'self' data:",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-src 'none'",
  "form-action 'none'",
].join("; ");

/** Call before the app is ready: the custom scheme must be declared first. */
export function declareAppScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
}

/** Serve the built UI from app://local/, refusing anything outside the UI folder. */
export function serveUi(uiRoot: string): void {
  const root = normalizeWindowsPath(uiRoot);
  if (!root.ok) throw new Error("The UI folder path is not valid.");
  protocol.handle(APP_SCHEME, async (request) => {
    const url = new URL(request.url);
    if (url.host !== "local") return new Response("Not found", { status: 404 });
    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, "") || "index.html";
    const target = joinWithin(root.path, relative);
    if (!target.ok) return new Response("Not found", { status: 404 });
    const response = await net.fetch(pathToFileURL(target.path).toString()).catch(() => null);
    if (response === null || !response.ok) return new Response("Not found", { status: 404 });
    const headers = new Headers(response.headers);
    headers.set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(response.body, { status: response.status, headers });
  });
  // Deny every permission request (camera, notifications, clipboard-read and so on) except one:
  // copying text to the clipboard, which the results grid uses and which needs a click or key press to work.
  // Compare scheme and host, because the origin of a custom scheme is not reliably reported as text.
  const allowed = (permission: string, requester: string): boolean => {
    if (permission !== "clipboard-sanitized-write") return false;
    try {
      const url = new URL(requester);
      return url.protocol === `${APP_SCHEME}:` && url.hostname === "local";
    } catch {
      return false;
    }
  };
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    callback(allowed(permission, details.requestingUrl));
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => allowed(permission, requestingOrigin));
}

/** Must match --topbar and the title bar height in styles.css, so the window buttons blend in. */
export const TITLE_BAR_COLOR = "#141b2d";
export const TITLE_BAR_HEIGHT = 48;

export interface WindowOptions {
  /** Size of the content in percent, from Settings > General. */
  readonly interfaceSize: number;
  /** Where the window was the last time, when that is still on a screen. */
  readonly place: Rectangle | null;
  readonly preloadPath: string;
  /** The window and taskbar icon (a PNG). */
  readonly iconPath: string;
  /** True in a packaged build; developer tools are only allowed when false. */
  readonly packaged: boolean;
}

/**
 * Make all of the page larger or smaller. Windows draws its own buttons over the title bar, so their height goes with it.
 * The browser engine remembers a zoom for each address, so this is also done after each load.
 */
export function applyInterfaceSize(win: BrowserWindow, percent: number): void {
  win.webContents.setZoomFactor(percent / 100);
  win.setTitleBarOverlay({ height: Math.round((TITLE_BAR_HEIGHT * percent) / 100) });
}

export function createMainWindow(options: WindowOptions): BrowserWindow {
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({
    ...(options.place ?? DEFAULT_WINDOW),
    minWidth: MIN_WINDOW.width,
    minHeight: MIN_WINDOW.height,
    title: "SQL Sight",
    icon: options.iconPath,
    // The page draws its own title bar; Windows still draws the minimize, maximize and close buttons over it.
    titleBarStyle: "hidden",
    titleBarOverlay: { color: TITLE_BAR_COLOR, symbolColor: "#ffffff", height: Math.round((TITLE_BAR_HEIGHT * options.interfaceSize) / 100) },
    // Windows 11 draws its Mica material behind the page where the page is see-through; elsewhere this is ignored.
    backgroundMaterial: "mica",
    backgroundColor: TITLE_BAR_COLOR,
    show: false,
    webPreferences: {
      preload: join(options.preloadPath),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
      zoomFactor: options.interfaceSize / 100,
      devTools: !options.packaged,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => {
    event.preventDefault();
  });
  win.webContents.on("will-attach-webview", (event) => {
    event.preventDefault();
  });
  win.once("ready-to-show", () => {
    win.show();
  });
  void win.loadURL(APP_PAGE_URL);
  return win;
}
