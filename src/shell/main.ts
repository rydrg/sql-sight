/**
 * Electron main process: starts the app and wires the real adapters to the
 * handlers. All decisions live in core/ and handlers.ts; this file only connects
 * things and is therefore kept short.
 */

import { randomUUID } from "node:crypto";
import { statSync, watch } from "node:fs";
import { dirname, join } from "node:path";
import { Worker } from "node:worker_threads";
import { Entry, findCredentials } from "@napi-rs/keyring";
import { app, clipboard, dialog, ipcMain, net, screen, session, shell } from "electron";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import { ensureDataReadme } from "../core/storage/dataReadme";
import { createHistoryService } from "../core/history/history";
import type { HistoryService, HistorySettings } from "../core/history/history";
import { BEFORE_CLOSE_EVENT, FILES_CHANGED_EVENT, METADATA_PROGRESS_EVENT, THEMES_CHANGED_EVENT } from "../core/ipc/contracts";
import { createSenderCheck } from "../core/ipc/sender";
import { BROWSER_FOLDER, resolveDataDir } from "../core/storage/dataDir";
import { createAutosaveStore } from "./autosaveStore";
import { createCloseGuard } from "./closeGuard";
import { FORGET_PASSWORDS_FLAG, forgetSavedPasswords } from "./cleanup";
import { createCredentialStore } from "./credentialStore";
import { createFolderWatcher } from "./folderWatcher";
import type { FolderWatcher, WatchFolder } from "./folderWatcher";
import { createEnvironmentStore } from "./environmentStore";
import { createHandlers } from "./handlers";
import { createDiagnosticLog } from "./diagnosticLog";
import { createHttpTransport } from "./httpTransport";
import { createResultWork, transferOf } from "./resultWorkerHost";
import { placeWindow } from "../core/window/bounds";
import { APP_PAGE_URL } from "../core/window/pageRules";
import { createWindowStateStore } from "./windowStateStore";
import { registerIpc } from "./ipcRegistration";
import { createNodeExportWriter, createNodeFileSystem } from "./nodeFileSystem";
import { createSessionStore } from "./sessionStore";
import { createHistorySettingsStore } from "./historySettingsStore";
import { createAssistantStore } from "./assistantStore";
import { createPreferencesStore } from "./preferencesStore";
import { createThemeStore } from "./themeStore";
import { isFailedReportPage } from "../core/bip/reportAddress";
import { createSsoSessions } from "./ssoSessions";
import { clearSignInSession, createSignInOpener, watchRedirects } from "./ssoWindow";
import { createMetadataStore } from "./metadataStore";
import { openSqliteHistoryStore } from "./sqliteHistoryStore";
import { createWorkspaceStore } from "./workspaceStore";
import { applyInterfaceSize, createMainWindow, declareAppScheme, serveUi } from "./window";

declareAppScheme();

let mainWindow: BrowserWindow | null = null;

/** Looked up at once, not in the background: the data folder must be known before Electron is ready. */
const directoryExists = (path: string): Promise<boolean> => Promise.resolve(statSync(path, { throwIfNoEntry: false })?.isDirectory() === true);

function openHistory(path: string, clock: { nowIso(): string }, settings: HistorySettings): HistoryService | null {
  try {
    return createHistoryService(openSqliteHistoryStore(path), clock, settings);
  } catch {
    return null;
  }
}

async function start(dataDir: { readonly path: string }): Promise<void> {
  const fs = createNodeFileSystem();

  // What the person must know about damaged files. The window asks for it when it has started.
  const notes: string[] = [];
  const note = (text: string): void => {
    notes.push(text);
  };

  // 1. Our own folder.
  await fs.makeDir(dataDir.path);
  await ensureDataReadme(fs, dataDir.path);

  // 2. Environments (no passwords in this file).
  // The themes folder is made at start, so people can drop theme files into it.
  const themeStore = createThemeStore(fs, dataDir.path);
  await themeStore.ensureFolder().catch(() => undefined);
  const environments = createEnvironmentStore(fs, dataDir.path, () => randomUUID());
  if ((await environments.load()).damaged) {
    dialog.showErrorBox("SQL Sight", "The environments file could not be read, so no environments are available and changes are turned off. Your file was not changed.");
  }

  // Tells the window (with no data) when a folder of an open file changes.
  const watchFolder: WatchFolder = (folder, onEvent, onError) => {
    const watcher = watch(folder, { persistent: false }, onEvent);
    watcher.on("error", onError);
    return watcher;
  };
  let themeWatcher: FolderWatcher | null = null;
  const folderWatcher = createFolderWatcher(watchFolder, () => {
    if (mainWindow !== null && !mainWindow.isDestroyed()) mainWindow.webContents.send(FILES_CHANGED_EVENT);
  });
  app.once("before-quit", () => {
    folderWatcher.close();
    themeWatcher?.close();
  });
  const workspace = createWorkspaceStore(fs, dataDir.path);
  if ((await workspace.load()).damaged) {
    dialog.showErrorBox("SQL Sight", "The settings file (pinned folders and recent files) could not be read. SQL Sight will run without it and will not change it.");
  }

  // 3. History is optional: without it the app still runs.
  const clock = { nowIso: () => new Date().toISOString() };
  const historySettings = createHistorySettingsStore(fs, dataDir.path);
  const history = openHistory(join(dataDir.path, "history.db"), clock, await historySettings.load());

  // The window closes only after its text is saved, or when the person says so.
  const askToSave = (mayAsk: boolean): void => {
    if (mainWindow !== null && !mainWindow.isDestroyed()) mainWindow.webContents.send(BEFORE_CLOSE_EVENT, mayAsk);
  };
  const closeGuard = createCloseGuard({
    requestSave: () => {
      askToSave(true);
    },
    confirmLoss: async () => {
      if (mainWindow === null) return true;
      const answer = await dialog.showMessageBox(mainWindow, {
        type: "warning",
        title: "SQL Sight",
        message: "SQL Sight could not save all your unsaved text.",
        detail: "If you close now, you can lose text. To keep it, keep the window open and copy the text or save it to a file.",
        buttons: ["Keep open", "Close and lose text"],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      return answer.response === 1;
    },
    close: () => mainWindow?.destroy(),
    startTimer: (run, ms) => {
      const timer = setTimeout(run, ms);
      return () => {
        clearTimeout(timer);
      };
    },
  });

  // 4. Wire the handlers to the real adapters.
  const diagnosticLog = createDiagnosticLog(dataDir.path, clock.nowIso);
  void diagnosticLog.removeOldFormat();
  // The log can be switched off in Settings > General. The switch is read once at start and updated when preferences are saved.
  const preferencesStore = createPreferencesStore(fs, dataDir.path, note);
  const firstPreferences = await preferencesStore.load();
  let diagnosticsOn = firstPreferences.diagnosticsEnabled;
  let interfaceSize: number = firstPreferences.interfaceSize;
  const diagnostics: typeof diagnosticLog.sink = (event, fields) => {
    if (diagnosticsOn) diagnosticLog.sink(event, fields);
  };
  diagnostics("app.start", { version: app.getVersion(), electron: process.versions.electron, packaged: app.isPackaged, platform: process.platform });
  const credentials = createCredentialStore((service, account) => new Entry(service, account), findCredentials);
  const api = createHandlers({
    environments,
    credentials,
    diagnostics,
    startupNotes: () => notes,
    work: createResultWork((job) => new Worker(join(app.getAppPath(), "dist", "worker.cjs"), { workerData: job, transferList: transferOf(job) })),
    transport: createHttpTransport({ fetchImpl: (url, init) => net.fetch(url, init), diagnostics, label: "password" }),
    sso: createSsoSessions({
      openWindow: createSignInOpener(() => mainWindow, diagnostics),
      makeTransport: (partition) => createHttpTransport({ fetchImpl: (url, init) => session.fromPartition(partition).fetch(url, init), credentials: "include", trackRequest: watchRedirects(partition), readRedirectPage: isFailedReportPage, diagnostics, label: "browser" }),
      clearPartition: clearSignInSession,
      newPartition: () => `sso-${randomUUID()}`,
    }),
    history,
    historySettings,
    metadata: createMetadataStore(fs, dataDir.path),
    assistant: createAssistantStore(fs, dataDir.path),
    preferences: preferencesStore,
    onPreferencesSaved: (saved) => {
      diagnosticsOn = saved.diagnosticsEnabled;
      if (saved.interfaceSize === interfaceSize) return;
      interfaceSize = saved.interfaceSize;
      if (mainWindow !== null) applyInterfaceSize(mainWindow, interfaceSize);
    },
    storage: {
      data: dataDir.path,
      autosave: join(dataDir.path, "autosave"),
      metadata: join(dataDir.path, "metadata"),
      history: join(dataDir.path, "history.db"),
      logs: diagnosticLog.folder,
      themes: join(dataDir.path, "config", "themes"),
    },
    themes: themeStore,
    watchThemes: (on) => {
      themeWatcher?.close();
      themeWatcher = null;
      if (!on) return;
      themeWatcher = createFolderWatcher(watchFolder, () => {
        if (mainWindow !== null && !mainWindow.isDestroyed()) mainWindow.webContents.send(THEMES_CHANGED_EVENT);
      });
      themeWatcher.watchFolder(themeStore.folder);
    },
    openFolder: async (path) => {
      const problem = await shell.openPath(path);
      if (problem !== "") throw new Error(problem);
    },
    closeWindow: () => {
      mainWindow?.close();
    },
    setWindowColours: (titleBar, symbols) => {
      mainWindow?.setTitleBarOverlay({ color: titleBar, symbolColor: symbols });
      mainWindow?.setBackgroundColor(titleBar);
    },
    updates: {
      currentVersion: app.getVersion(),
      // Asked only when the person clicks Check for updates. No cookies, no credentials, nothing about the person is sent.
      fetchReleases: async (url, timeoutMs) => {
        const response = await net.fetch(url, { credentials: "omit", headers: { accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(timeoutMs) });
        const text = await response.text();
        return { status: response.status, text: text.slice(0, 2_000_001) };
      },
    },
    openExternal: (url) => shell.openExternal(url),
    clipboard: { writeText: (text) => clipboard.writeText(text), readText: () => clipboard.readText() },
    files: fs,
    exportWriter: createNodeExportWriter(),
    dialogs: {
      chooseSavePath: async ({ defaultName, kind }) => {
        const filters = { csv: [{ name: "CSV", extensions: ["csv"] }], xlsx: [{ name: "Excel", extensions: ["xlsx"] }], sql: [{ name: "SQL", extensions: ["sql", "txt"] }] };
        const options = { defaultPath: defaultName, filters: filters[kind] };
        const result = mainWindow === null ? await dialog.showSaveDialog(options) : await dialog.showSaveDialog(mainWindow, options);
        return result.canceled || result.filePath === "" ? null : result.filePath;
      },
      chooseOpenPath: async () => {
        const options = { properties: ["openFile" as const], filters: [{ name: "SQL", extensions: ["sql", "txt"] }] };
        const result = mainWindow === null ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(mainWindow, options);
        return result.canceled ? null : (result.filePaths[0] ?? null);
      },
      chooseFolder: async () => {
        const options = { properties: ["openDirectory" as const] };
        const result = mainWindow === null ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(mainWindow, options);
        return result.canceled ? null : (result.filePaths[0] ?? null);
      },
    },
    workspace,
    watcher: folderWatcher,
    progress: (progress) => {
      if (mainWindow !== null && !mainWindow.isDestroyed()) mainWindow.webContents.send(METADATA_PROGRESS_EVENT, progress);
    },
    autosave: createAutosaveStore(fs, dataDir.path, () => workspace.get().autosaveFolder),
    session: createSessionStore(fs, dataDir.path, note, () => Date.now()),
    onReadyToClose: closeGuard.answered,
    clock,
    newId: () => randomUUID(),
    nowMs: () => performance.now(),
  });

  // 5. Only our own page, in its top frame, may talk to us.
  const senderAllowed = createSenderCheck([APP_PAGE_URL]);
  registerIpc<IpcMainInvokeEvent>(ipcMain, api, (event) => {
    const frame = event.senderFrame;
    return (
      frame !== null &&
      mainWindow !== null &&
      event.sender === mainWindow.webContents &&
      senderAllowed({ url: frame.url, isMainFrame: frame === event.sender.mainFrame })
    );
  }, (channel, reason) => {
    diagnostics("ipc.refused", { channel, reason });
  });

  serveUi(join(app.getAppPath(), "dist", "ui"));
  const windowStates = createWindowStateStore(fs, dataDir.path);
  const lastWindow = await windowStates.load();
  const window = createMainWindow({ interfaceSize, place: placeWindow(lastWindow, screen.getAllDisplays().map((d) => d.workArea)), preloadPath: join(app.getAppPath(), "dist", "preload.cjs"), iconPath: join(app.getAppPath(), "dist", "ui", "icon.ico"), packaged: app.isPackaged });
  mainWindow = window;
  window.webContents.on("did-navigate", () => {
    applyInterfaceSize(window, interfaceSize);
  });
  if (lastWindow?.maximized === true) window.maximize();
  mainWindow.on("close", (event) => {
    void windowStates.save({ ...window.getNormalBounds(), maximized: window.isMaximized() });
    if (!closeGuard.closing()) event.preventDefault();
  });
  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    diagnostics("window.gone", { reason: details.reason });
    closeGuard.pageGone();
    if (details.reason !== "clean-exit" && !window.isDestroyed()) void recoverWindow(window, closeGuard.pageBack);
  });
  // Windows is shutting down or signing out. It does not wait for an answer, but this gives the save a head start.
  mainWindow.on("query-session-end", () => {
    askToSave(false);
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

/** The page stopped. Its text is in the autosave folder, so the page can start again with it. */
async function recoverWindow(window: BrowserWindow, pageBack: () => void): Promise<void> {
  const answer = await dialog.showMessageBox(window, {
    type: "error",
    title: "SQL Sight",
    message: "The SQL Sight window stopped.",
    detail: "Your text is saved up to the last second. Open the window again to continue.",
    buttons: ["Open again", "Close SQL Sight"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (window.isDestroyed()) return;
  if (answer.response !== 0) {
    window.destroy();
    return;
  }
  pageBack();
  window.webContents.reload();
}

/** Run by the uninstaller. No window opens. Exit code 0: no password of this copy is left. */
async function forgetPasswords(dataDir: string): Promise<void> {
  const known = createEnvironmentStore(createNodeFileSystem(), dataDir, () => randomUUID());
  // A list that cannot be read can name passwords that are still saved.
  const { damaged } = await known.load();
  const { failed } = await forgetSavedPasswords(known.list().map((e) => e.id), createCredentialStore((service, account) => new Entry(service, account), findCredentials));
  app.exit(damaged || failed > 0 ? 1 : 0);
}

async function launch(): Promise<void> {
  const forgetting = process.argv.includes(FORGET_PASSWORDS_FLAG);
  // Where do our files live?
  const dataDir = await resolveDataDir({
    argv: process.argv.slice(app.isPackaged ? 1 : 2),
    env: process.env,
    exeDir: dirname(app.getPath("exe")),
    localAppData: process.env["LOCALAPPDATA"],
    directoryExists,
  });
  if (!dataDir.ok) {
    if (forgetting) {
      app.exit(1);
      return;
    }
    await app.whenReady();
    dialog.showErrorBox("SQL Sight cannot start", dataDir.message);
    app.quit();
    return;
  }
  // The browser engine keeps its caches with our other files. Its usual place is the roaming profile, which a portable
  // copy must not use. This works only before Electron is ready.
  app.setPath("userData", join(dataDir.path, BROWSER_FOLDER));
  if (forgetting) {
    await forgetPasswords(dataDir.path);
    return;
  }
  // One copy at a time for each data folder: a second launch just brings the first to the front.
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  app.on("second-instance", () => {
    if (mainWindow?.isMinimized() === true) mainWindow.restore();
    mainWindow?.focus();
  });
  app.on("window-all-closed", () => {
    app.quit();
  });
  await app.whenReady();
  await start(dataDir);
}

void launch().catch(() => {
  if (process.argv.includes(FORGET_PASSWORDS_FLAG)) {
    app.exit(1);
    return;
  }
  dialog.showErrorBox("SQL Sight cannot start", "SQL Sight had a problem at the start. Close it and try again.");
  app.quit();
});
