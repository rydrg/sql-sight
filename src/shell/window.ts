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
import { APP_PAGE_URL, APP_SCHEME, CONTENT_SECURITY_POLICY, isPermissionAllowed } from "../core/window/pageRules";
import { joinWithin, normalizeWindowsPath } from "../core/path/windowsPath";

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
  // Camera, notifications, clipboard-read and so on are all refused.
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    callback(isPermissionAllowed(permission, details.requestingUrl));
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => isPermissionAllowed(permission, requestingOrigin));
}

/** Must match --topbar and the title bar height in styles.css, so the window buttons blend in. */
export const TITLE_BAR_COLOR = "#141b2d";
export const TITLE_BAR_HEIGHT = 48;
/** The window buttons stop above the theme's line under the title bar, so the line runs the full width. */
const BUTTONS_HEIGHT = TITLE_BAR_HEIGHT - 2;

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
  win.setTitleBarOverlay({ height: Math.round((BUTTONS_HEIGHT * percent) / 100) });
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
    titleBarOverlay: { color: TITLE_BAR_COLOR, symbolColor: "#ffffff", height: Math.round((BUTTONS_HEIGHT * options.interfaceSize) / 100) },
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
