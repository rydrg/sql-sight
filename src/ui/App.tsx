import { FIRST_SEARCH, searchText, textToFind } from "./logic/search";
import type { SearchState, SearchTab } from "./logic/search";
import { SearchCard } from "./components/SearchCard";
import { formatCount } from "./logic/format";
import type { GuideId } from "../core/guides";
import { applyRowLimit } from "../core/sql/rowLimit";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { extractBindNames } from "../core/binds/binds";
import { BindDialog } from "./components/BindDialog";
import { AboutDialog } from "./components/AboutDialog";
import { ShortcutsDialog } from "./components/ShortcutsDialog";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { SaveChangesDialog } from "./components/SaveChangesDialog";
import { Resizer } from "./components/Resizer";
import { EditorPane } from "./components/EditorPane";
import type { EditorApi } from "./components/EditorPane";
import { FileBanner } from "./components/FileBanner";
import { IconRail } from "./components/IconRail";
import { Notices } from "./components/Notices";
import { IconToolbar } from "./components/IconToolbar";
import type { ToolButton } from "./components/IconToolbar";
import type { AppView } from "./components/IconRail";
import { SettingsView } from "./components/SettingsView";
import type { SettingsSection } from "./components/SettingsView";
import { TablesView } from "./components/TablesView";
import { CollapseIcon } from "./components/Icons";
import type { MenuGroup } from "./components/TopBar";
import { SidePanel } from "./components/SidePanel";
import { StatusBar } from "./components/StatusBar";
import { DOCUMENT_PANEL_ID, TabStrip } from "./components/TabStrip";
import { Toolbar } from "./components/Toolbar";
import { TopBar } from "./components/TopBar";
import { Workspace } from "./components/Workspace";
import { formatSql } from "../core/sql/format";
import { formatSelection } from "../core/sql/formatSelection";
import { pickStatement } from "../core/sql/statements";
import type { RunQuery } from "../core/sql/statements";
import { buildInList } from "../core/sql/inList";
import { buildStarReplacement, planStarExpansion } from "../core/sql/expandStar";
import { FONT_SIZE_RANGE, PANEL_WIDTH_RANGE } from "../core/preferences/preferences";
import type { Preferences } from "../core/preferences/preferences";
import { syncFields } from "./logic/bindForm";
import { freshView } from "./logic/grid";
import type { GridView } from "./logic/grid";
import { autosaveStatus, documentsReducer, initialDocuments, isChangedFile, needsCloseConfirm, safeToClose } from "./logic/documents";
import { IDLE, shownResult } from "./logic/runState";
import type { RunEnvironment } from "./logic/runState";
import { useEnvironments } from "./useEnvironments";
import { useMetadata } from "./useMetadata";
import { buildSuggestions } from "./logic/suggest";
import { selectStatement } from "./logic/metadata";
import { askAbout, openedMessage, schemaTables, withTimeout } from "./logic/assistant";
import { providerById } from "../core/assistant/assistant";
import { useClient } from "./clientContext";
import type { EnvironmentSummary } from "../core/ipc/contracts";
import { AskAiDialog } from "./components/AskAiDialog";
import { useAssistant } from "./useAssistant";
import { useSignIn } from "./useSignIn";
import { AppToaster, useToast } from "./components/Toasts";
import { MetadataProgressToast } from "./components/MetadataProgressToast";
import { addNotice, removeNotice } from "./logic/notices";
import { useFiles } from "./useFiles";
import { usePersistence } from "./usePersistence";
import { useWorkspace } from "./useWorkspace";
import { useRunner } from "./useRunner";
import type { RunLimits } from "./useRunner";
import { useAppTheme } from "./useAppTheme";
import { NARROW, useMedia } from "./useMedia";
import { FluentProvider } from "@fluentui/react-components";
import { FocusHomeContext, isDialogOpen } from "./useReturnFocus";
import { focusRegion, moveToRegion } from "./focusRegion";
import { environmentOptionLabel } from "./logic/environmentForm";
import { usePreferences } from "./usePreferences";

export function App() {
  const prefs = usePreferences();
  const appTheme = useAppTheme(prefs.preferences.theme, prefs.preferences.followSystemTheme);
  const { state: environments, reload } = useEnvironments();
  const [documents, dispatch] = useReducer(documentsReducer, undefined, () => initialDocuments(crypto.randomUUID()));
  const runner = useRunner();
  const [message, setMessage] = useState("");
  const notify = useCallback((text: string): void => {
    setMessage(text);
  }, []);
  // A message stays for a few seconds.
  useEffect(() => {
    if (message === "") return;
    const timer = window.setTimeout(() => {
      setMessage("");
    }, 6000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [message]);
  // Problems with files stay above every view until the person closes them.
  const [problems, setProblems] = useState<readonly string[]>([]);
  const onProblem = useCallback((text: string): void => {
    setProblems((current) => addNotice(current, text));
  }, []);
  const workspace = useWorkspace(onProblem);
  const files = useFiles({ documents, dispatch, notify, onProblem, onFilesChanged: () => void workspace.reload() });
  /** The app closes and files have changes: the answer of the person goes to `answer`. True: go on and close. */
  const [exitQuestion, setExitQuestion] = useState<{ readonly answer: (goOn: boolean) => void } | null>(null);
  const askAboutFiles = useRef(
    (): Promise<boolean> =>
      new Promise((resolve) => {
        setExitQuestion({ answer: resolve });
      }),
  );
  const persistence = usePersistence(documents, dispatch, onProblem, askAboutFiles);
  const [view, setView] = useState<AppView>("code");
  const [panelOpen, setPanelOpen] = useState(true);
  // With little space the side panel makes room for the editor. It comes back when there is space again.
  const narrow = useMedia(NARROW);
  const closedForSpace = useRef(false);
  const panelOpenRef = useRef(panelOpen);
  panelOpenRef.current = panelOpen;
  useEffect(() => {
    if (narrow) {
      closedForSpace.current = panelOpenRef.current;
      setPanelOpen(false);
    } else if (closedForSpace.current) {
      closedForSpace.current = false;
      setPanelOpen(true);
    }
  }, [narrow]);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // Row limit and timeout set from the Run bar pills. They last for the next run of that tab only.
  const [limitOverrides, setLimitOverrides] = useState<Readonly<Record<string, RunLimits>>>({});
  // The overrides a run in progress was started with, so its "Running…" line shows the limits it really has.
  const [limitsInUse, setLimitsInUse] = useState<Readonly<Record<string, RunLimits>>>({});
  // The panel width follows the pointer while dragging; it is saved when the drag ends.
  const [liveWidth, setLiveWidth] = useState<number | null>(null);
  // Once the saved preferences arrive, honour "start with the panel hidden".
  const startApplied = useRef(false);
  useEffect(() => {
    if (!prefs.loaded || startApplied.current) return;
    startApplied.current = true;
    if (prefs.preferences.startPanelHidden) {
      closedForSpace.current = false;
      setPanelOpen(false);
    }
  }, [prefs.loaded, prefs.preferences.startPanelHidden]);
  // Find, Replace and Mark. What was typed stays while the app runs, and goes nowhere else.
  /** The limit that the Query menu asked for. A new number opens its editor in the toolbar. */
  const [limitAsked, setLimitAsked] = useState<{ readonly limit: "rowLimit" | "timeoutSeconds"; readonly at: number }>({ limit: "rowLimit", at: 0 });
  const [searchState, setSearchState] = useState<SearchState>(FIRST_SEARCH);
  /** 0: the card is closed. A new number gives its field the focus. */
  const [searchOpened, setSearchOpened] = useState(0);
  const [searchMessage, setSearchMessage] = useState({ text: "", at: 0 });
  const openSearch = (tab: SearchTab): void => {
    const selected = textToFind(editorApi.current?.search.selectedText() ?? "");
    setSearchState((current) => ({ ...current, tab, find: selected ?? current.find }));
    setSearchOpened((n) => n + 1);
  };
  const closeSearch = (): void => {
    setSearchOpened(0);
    editorApi.current?.focus();
  };
  /** F3 and Shift+F3, also when the card is closed. */
  const findAgain = (backwards: boolean): void => {
    if (searchState.find === "") {
      openSearch("find");
      return;
    }
    const step = editorApi.current?.search.step(searchState.find, searchState.options, backwards);
    if (step === undefined) return;
    const said = searchText.step(step);
    if (searchOpened > 0) setSearchMessage((m) => ({ text: said, at: m.at + 1 }));
    else if (said !== "") notify(said);
  };
  const [bindPromptFor, setBindPromptFor] = useState<{ readonly id: string; readonly query: RunQuery } | null>(null);
  const [confirmCloseFor, setConfirmCloseFor] = useState<string | null>(null);
  const [confirmCloseAll, setConfirmCloseAll] = useState(false);
  // Each tab's filter and sort. A view belongs to one result: a new result starts fresh.
  const [views, setViews] = useState<Readonly<Record<string, GridView>>>({});

  const active = documents.docs.find((d) => d.id === documents.activeId) ?? documents.docs[0];
  const environmentOf = (environmentId: string | null) => environments.environments.find((e) => e.id === environmentId) ?? null;
  const activeEnvironment = environmentOf(active?.environmentId ?? null);
  const activeRun = (active !== undefined ? runner.runs[active.id] : undefined) ?? IDLE;
  const running = activeRun.status === "running";
  const activeResultId = shownResult(activeRun)?.resultId ?? "";
  const savedView = active === undefined ? undefined : views[active.id];
  const activeView = savedView?.resultId === activeResultId ? savedView : freshView(activeResultId);
  const canRun = activeEnvironment !== null && active !== undefined && active.text.trim() !== "";

  /** The question to sign in through the browser before a query can run, or null. */
  const [signInQuestion, setSignInQuestion] = useState<{ readonly environment: EnvironmentSummary; readonly ended: boolean; readonly run: () => void } | null>(null);
  /**
   * Run a query. With browser sign-in, ask to sign in when that is necessary, and only then. After signing in
   * the query runs once: if it is refused again, the message says so, and no second window opens.
   */
  const runOn = async (tabId: string, environment: EnvironmentSummary, query: RunQuery, binds: Parameters<typeof runner.run>[3]): Promise<void> => {
    const limits = limitOverrides[tabId];
    const ask = (ended: boolean): void => {
      setSignInQuestion({ environment, ended, run: () => { void runWithLimits(tabId, environment, query, binds, limits); } });
    };
    const state = signIn.stateOf(environment.id);
    if (environment.authMode === "sso" && (state === null || state === "expired")) {
      ask(state === "expired");
      return;
    }
    const failure = await runWithLimits(tabId, environment, query, binds, limits);
    if (environment.authMode === "sso" && failure === "auth") ask(true);
  };
  /** Start a run with the limits set from the pills (if any), then forget those limits: they are for one run. */
  const runWithLimits = async (tabId: string, environment: RunEnvironment, query: RunQuery, binds: Parameters<typeof runner.run>[3], limits: RunLimits | undefined): Promise<string | null> => {
    const without = (current: Readonly<Record<string, RunLimits>>): Record<string, RunLimits> => Object.fromEntries(Object.entries(current).filter(([id]) => id !== tabId));
    if (limits !== undefined) {
      setLimitOverrides(without);
      setLimitsInUse((current) => ({ ...current, [tabId]: limits }));
    }
    const failure = await runner.run(tabId, environment, query, binds, limits);
    if (limits !== undefined) setLimitsInUse(without);
    return failure;
  };
  /** Set one of a tab's limits for its next run, or null to go back to the default. */
  const setOverride = (tabId: string, which: "rowLimit" | "timeoutSeconds", value: number | null): void => {
    setLimitOverrides((current) => {
      const before = current[tabId];
      const rowLimit = which === "rowLimit" ? value : (before?.rowLimit ?? null);
      const timeoutSeconds = which === "timeoutSeconds" ? value : (before?.timeoutSeconds ?? null);
      const merged: RunLimits = { ...(rowLimit === null ? {} : { rowLimit }), ...(timeoutSeconds === null ? {} : { timeoutSeconds }) };
      const rest = Object.fromEntries(Object.entries(current).filter(([id]) => id !== tabId));
      return Object.keys(merged).length === 0 ? rest : { ...rest, [tabId]: merged };
    });
  };

  /** Run the selected text, or the statement at the cursor. Asks for bind values first when it has named binds. */
  const startRun = (): void => {
    if (active === undefined || activeEnvironment === null || active.text.trim() === "" || running) return;
    const query = pickStatement(active.text, editorApi.current?.selection() ?? null);
    if (extractBindNames(query.sql).length > 0) setBindPromptFor({ id: active.id, query });
    else void runOn(active.id, activeEnvironment, query, {});
  };
  // The editor's F5 key is registered once, so it calls whatever the latest render defined.
  const startRunRef = useRef(startRun);
  startRunRef.current = startRun;

  // Keyboard shortcuts for files. The latest actions are read through a ref so the listener is added once.
  const shortcutRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  shortcutRef.current = (event) => {
    // A dialog blocks the page, and the page includes its shortcuts.
    if (isDialogOpen()) return;
    if (event.key === "F6" && !event.ctrlKey && !event.altKey && !event.metaKey) {
      moveToRegion(event.shiftKey, () => editorApi.current?.focus());
      event.preventDefault();
      return;
    }
    // Nothing has the keyboard focus (it was lost after a button press, a menu or a dialog): Tab types in the editor instead of jumping to the first control.
    if (event.key === "Tab" && !event.ctrlKey && !event.altKey && !event.metaKey && view === "code" && (document.activeElement === document.body || document.activeElement === null)) {
      if (!event.shiftKey) editorApi.current?.typeTab();
      else editorApi.current?.focus();
      event.preventDefault();
      return;
    }
    // The editor has these keys too, and tells us here when it used them.
    if (view === "code" && !event.defaultPrevented && !event.altKey && !event.shiftKey && ((event.key === "F5" && !event.ctrlKey) || (event.key === "Enter" && event.ctrlKey))) {
      startRun();
      event.preventDefault();
      return;
    }
    if (view === "code" && event.key === "F3" && !event.ctrlKey && !event.altKey) {
      findAgain(event.shiftKey);
      event.preventDefault();
      return;
    }
    // Escape in the editor closes the card, but first what the editor itself has open.
    if (view === "code" && event.key === "Escape" && !event.defaultPrevented && searchOpened > 0 && document.activeElement?.closest(".monaco-editor") != null) {
      closeSearch();
      event.preventDefault();
      return;
    }
    if (!event.ctrlKey || active === undefined) return;
    // Ctrl+Tab and Ctrl+Shift+Tab: the next and the previous tab, as in a browser.
    if (event.key === "Tab" && !event.altKey) {
      const at = documents.docs.findIndex((d) => d.id === active.id);
      const next = documents.docs[(at + (event.shiftKey ? documents.docs.length - 1 : 1)) % documents.docs.length];
      if (next !== undefined && view === "code") dispatch({ type: "activate", id: next.id });
      event.preventDefault();
      return;
    }
    // Ctrl+Shift+PageUp / PageDown move the active tab one place left or right.
    if (event.shiftKey && !event.altKey && (event.key === "PageUp" || event.key === "PageDown")) {
      const at = documents.docs.findIndex((d) => d.id === active.id);
      const beforeId = event.key === "PageUp" ? documents.docs[at - 1]?.id : (documents.docs[at + 2]?.id ?? null);
      if (beforeId !== undefined && view === "code") dispatch({ type: "move", id: active.id, beforeId });
      event.preventDefault();
      return;
    }
    const key = event.key.toLowerCase();
    if (event.altKey) {
      if (key !== "s" || event.shiftKey) return;
      void saveAll();
      event.preventDefault();
      return;
    }
    if (key === "o") void files.openWithDialog();
    else if (key === "n" && !event.shiftKey) newTab();
    else if (view === "code" && !event.shiftKey && (key === "f" || key === "h" || key === "m")) openSearch(key === "f" ? "find" : key === "h" ? "replace" : "mark");
    else if (key === "=" || key === "+") zoom(1);
    else if (key === "-") zoom(-1);
    else if (key === "s") void (event.shiftKey ? files.saveAs(active.id) : files.save(active.id));
    else if (key === "w" && view === "code") (event.shiftKey ? requestCloseAll : () => { requestClose(active.id); })();
    else return;
    event.preventDefault();
  };
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => {
      shortcutRef.current(event);
    };
    window.addEventListener("keydown", listener);
    return () => {
      window.removeEventListener("keydown", listener);
    };
  }, []);

  // The name in the taskbar and in Alt+Tab.
  const windowTitle = view === "tables" ? "Tables and Views - SQL Sight" : view === "settings" ? "Settings - SQL Sight" : active === undefined ? "SQL Sight" : [active.title, ...(activeEnvironment === null ? [] : [environmentOptionLabel(activeEnvironment)]), "SQL Sight"].join(" - ");
  useEffect(() => {
    document.title = windowTitle;
  }, [windowTitle]);

  const formatActive = (): void => {
    if (active === undefined) return;
    const options = { indent: prefs.preferences.formatIndent, style: prefs.preferences.format };
    // With text selected, only that part is formatted (widened to the statement when the selection is not complete).
    const selection = editorApi.current?.selection() ?? null;
    if (selection !== null && selection.start !== selection.end) {
      const part = formatSelection(active.text, selection.start, selection.end, options);
      if (!part.ok) notify(part.message);
      else if (part.unchanged) notify(part.widened ? "The statement is already formatted." : "The selection is already formatted.");
      else {
        editorApi.current?.replaceRange(part.start, part.end, part.text);
        if (part.widened) notify("The selection was not complete. SQL Sight formatted the full statement.");
      }
      return;
    }
    const result = formatSql(active.text, options);
    if (!result.ok) notify(result.message);
    else if (result.unchanged) notify("The query is already formatted.");
    else dispatch({ type: "replace", id: active.id, text: result.text });
  };
  /** Turn the copied values into an IN list at the cursor. */
  const pasteInList = async (): Promise<void> => {
    const read = await client.readClipboard({});
    if (!read.ok) {
      toast("error", read.error.message);
      return;
    }
    const list = buildInList(read.value.text);
    if (!list.ok) {
      toast("error", list.message);
      return;
    }
    editorApi.current?.insertText(list.text);
    toast("ok", `Inserted ${String(list.count)} value${list.count === 1 ? "" : "s"} as an IN list${list.duplicates > 0 ? `, leaving out ${String(list.duplicates)} repeated` : ""}.`);
  };
  /** Replace the * at the cursor with the column names of the query's tables. */
  const expandStar = async (): Promise<void> => {
    const api = editorApi.current;
    const range = api?.selection() ?? null;
    if (api === null || range === null || active === undefined) return;
    const planned = planStarExpansion(active.text, range.start, range.end);
    if (!planned.ok) {
      toast("error", planned.message);
      return;
    }
    if (activeEnvironment === null) {
      toast("error", "Choose an environment first. SQL Sight gets the columns from it.");
      return;
    }
    // Columns come from the saved names, or from the tenant the first time a table is asked about.
    const found = new Map<string, readonly string[]>();
    for (const part of planned.plan.tables) {
      if (!found.has(part.table)) found.set(part.table, await withTimeout(metadata.columnsOf(part.table), 15000, [] as readonly string[]));
    }
    const built = buildStarReplacement(planned.plan, found);
    if (!built.ok) {
      toast("error", built.message);
      return;
    }
    api.replaceRange(planned.plan.start, planned.plan.end, built.text);
    toast("ok", `Replaced the * with ${String(built.count)} column${built.count === 1 ? "" : "s"}.`);
  };
  const openSearchRef = useRef(openSearch);
  openSearchRef.current = openSearch;
  // The card belongs to the editor, which goes away with the Code view.
  useEffect(() => {
    if (view !== "code") setSearchOpened(0);
  }, [view]);
  const formatRef = useRef(formatActive);
  formatRef.current = formatActive;

  // The Tables and Views page can look at another environment than the tab's; the editor is not shown then, so autocomplete is unaffected.
  const [browseEnvironment, setBrowseEnvironment] = useState<string | null>(null);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("general");
  const toast = useToast();
  const client = useClient();
  const assistant = useAssistant();
  const signIn = useSignIn();
  const refreshSignIn = signIn.refresh;
  /** The question being shown before it is sent, or null. */
  const [question, setQuestion] = useState<string | null>(null);
  /** Gather the query, the last error and column names, and show the question made from them. Nothing leaves the app yet. */
  const askAi = async (): Promise<void> => {
    if (active === undefined) return;
    const about = askAbout(active.text, editorApi.current?.selection() ?? null, activeRun);
    const names = schemaTables(about.sql, metadata.tables);
    // Column names come from the saved names; a slow lookup is skipped rather than waited for.
    const schema = await Promise.all(
      names.map(async (table) => ({ table, columns: [...(await withTimeout(metadata.columnsOf(table), 4000, [] as readonly string[]))] })),
    );
    const built = await client.buildQuestion({ ...about, schema });
    if (built.ok) setQuestion(built.value.question);
    else toast("error", built.error.message);
  };
  /** Hand the question, as the person left it, to the chosen provider. */
  const sendQuestion = async (text: string): Promise<void> => {
    // Remember that the person has seen what this provider is sent.
    if (!assistant.settings.acknowledged) await assistant.save({ ...assistant.settings, acknowledged: true });
    const answer = await client.askAssistant({ question: text });
    if (answer.ok) toast("ok", openedMessage(answer.value));
    else toast("error", answer.error.message);
  };
  /** The person agreed to sign in: open the window, then run the query that was waiting. */
  const signInAndRun = async (waiting: NonNullable<typeof signInQuestion>): Promise<void> => {
    setSignInQuestion(null);
    const problem = await signIn.signIn(waiting.environment.id);
    if (problem === null) waiting.run();
    else toast("error", `${problem} The query did not run.`);
  };
  // A refused query may mean the sign-in expired, so look again whenever a run ends.
  const runStatus = activeRun.status;
  useEffect(() => {
    if (runStatus !== "running") void refreshSignIn();
  }, [runStatus, refreshSignIn]);
  // When a run ends the Run button may still hold the focus (or the focus is lost): give it back to the editor, so typing and Tab go there.
  useEffect(() => {
    if (runStatus === "running") return;
    const el = document.activeElement;
    if (el === document.body || (el instanceof HTMLElement && el.closest(".toolbar") !== null)) editorApi.current?.focus();
  }, [runStatus]);
  /** Double-click on a table: fill an empty tab with SELECT * FROM it, otherwise open a new tab so the current query is not touched. */
  // A new tab starts on the environment chosen in Settings, or else on the one of the tab it was opened from.
  const newTabEnvironment = (): string | null => {
    const chosen = prefs.preferences.newTabEnvironmentId;
    return chosen !== null && environments.environments.some((e) => e.id === chosen) ? chosen : (active?.environmentId ?? null);
  };
  const selectAllFrom = (table: string): void => {
    if (active === undefined) return;
    const sql = selectStatement(table);
    if (active.text.trim() === "") {
      dispatch({ type: "replace", id: active.id, text: sql });
      return;
    }
    const id = crypto.randomUUID();
    dispatch({ type: "new", id, environmentId: newTabEnvironment() });
    dispatch({ type: "edit", id, text: sql });
    toast("info", "This tab has a query. The SELECT is in a new tab.");
  };
  const browsing = view === "tables";
  // The Tables and Views page starts on the tab's environment, or the first one when the tab has none.
  const browseId = browseEnvironment ?? active?.environmentId ?? environments.environments[0]?.id ?? null;
  const metadata = useMetadata(browsing ? browseId : (active?.environmentId ?? null));
  const editorApi = useRef<EditorApi | null>(null);
  // The editor asks for suggestions through a ref, so it always sees the newest names.
  const suggestRef = useRef(metadata);
  suggestRef.current = metadata;
  const suggest = useCallback(
    (text: string, offset: number) => {
      const m = suggestRef.current;
      return buildSuggestions(text, offset, { tables: m.tables, prefixGroups: m.settings.applications.map((a) => a.prefixes), columnsOf: m.columnsOf });
    },
    [],
  );

  const latestDocs = useRef(documents.docs);
  latestDocs.current = documents.docs;
  const closeNow = (id: string): void => {
    runner.drop(id);
    // What a tab ran is forgotten with the tab, and so is its result.
    void client.closeTab({ tabId: id });
    dispatch({ type: "close", id, replacementId: crypto.randomUUID() });
  };
  const requestClose = (id: string): void => {
    const doc = documents.docs.find((d) => d.id === id);
    if (doc !== undefined && needsCloseConfirm(doc)) setConfirmCloseFor(id);
    else closeNow(id);
  };

  const closeAllNow = (): void => {
    for (const doc of documents.docs) closeNow(doc.id);
  };
  const requestCloseAll = (): void => {
    if (documents.docs.some(needsCloseConfirm)) setConfirmCloseAll(true);
    else closeAllNow();
  };
  /** Save these tabs one by one, then close all of `closing`. Nothing closes when one save fails or is cancelled. */
  const saveAndClose = async (closing: readonly string[]): Promise<void> => {
    const savedTexts = new Map<string, string>();
    for (const doc of documents.docs.filter((d) => closing.includes(d.id) && needsCloseConfirm(d))) {
      // The person sees which text the Save as window is for.
      dispatch({ type: "activate", id: doc.id });
      const savedText = await files.save(doc.id);
      if (savedText === null) return;
      savedTexts.set(doc.id, savedText);
    }
    if (latestDocs.current.every((d) => !closing.includes(d.id) || safeToClose(d, savedTexts.get(d.id)))) closing.forEach(closeNow);
  };
  const changedFiles = documents.docs.filter(isChangedFile);
  const answerExit = (goOn: boolean): void => {
    exitQuestion?.answer(goOn);
    setExitQuestion(null);
  };
  /** Save each changed file, then close the app. It stays open when one save fails or is cancelled. */
  const saveFilesAndExit = async (): Promise<void> => {
    const answer = exitQuestion?.answer;
    setExitQuestion(null);
    if (answer === undefined) return;
    setView("code");
    const savedTexts = new Map<string, string>();
    for (const doc of changedFiles) {
      dispatch({ type: "activate", id: doc.id });
      const savedText = await files.save(doc.id);
      if (savedText === null) {
        answer(false);
        return;
      }
      savedTexts.set(doc.id, savedText);
    }
    // Text that was typed while a file was written is not in that file.
    answer(latestDocs.current.every((d) => !isChangedFile(d) || d.text === savedTexts.get(d.id)));
  };
  const saveAll = async (): Promise<void> => {
    for (const doc of documents.docs) {
      if (doc.tab.hasUnsavedEdits) await files.save(doc.id);
    }
  };
  const newTab = (): void => {
    setView("code");
    dispatch({ type: "new", id: crypto.randomUUID(), environmentId: newTabEnvironment() });
  };
  /** Change one or more preferences and save them. */
  const setPref = (change: Partial<Preferences>): void => {
    void prefs.save({ ...prefs.preferences, ...change }).then((problem) => {
      if (problem !== null) toast("error", problem);
    });
  };
  const zoom = (delta: number): void => {
    const next = Math.min(FONT_SIZE_RANGE.max, Math.max(FONT_SIZE_RANGE.min, prefs.preferences.editorFontSize + delta));
    if (next !== prefs.preferences.editorFontSize) setPref({ editorFontSize: next });
  };

  const look = useMemo(
    () => ({
      editorFont: prefs.preferences.editorFont,
      editorFontSize: prefs.preferences.editorFontSize,
      tabKey: prefs.preferences.tabKey,
      wordWrap: prefs.preferences.wordWrap,
      lineNumbers: prefs.preferences.lineNumbers,
      indentGuides: prefs.preferences.indentGuides,
      showWhitespace: prefs.preferences.showWhitespace,
    }),
    [prefs.preferences.editorFont, prefs.preferences.editorFontSize, prefs.preferences.tabKey, prefs.preferences.wordWrap, prefs.preferences.lineNumbers, prefs.preferences.indentGuides, prefs.preferences.showWhitespace],
  );

  if (active === undefined) return null;
  const tabs = documents.docs.map((doc) => ({
    id: doc.id,
    title: doc.title,
    dirty: doc.tab.hasUnsavedEdits,
    environmentType: environmentOf(doc.environmentId)?.type ?? null,
    running: runner.runs[doc.id]?.status === "running",
  }));
  const bindDoc = documents.docs.find((d) => d.id === bindPromptFor?.id);
  const closeDoc = documents.docs.find((d) => d.id === confirmCloseFor);

  /** Open SELECT * from a table in a new tab of the environment being browsed, and run it. */
  const previewTable = (table: string): void => {
    const environment = environmentOf(browseId);
    if (environment === null) {
      toast("error", "Choose an environment first.");
      return;
    }
    const id = crypto.randomUUID();
    const sql = selectStatement(table);
    dispatch({ type: "new", id, environmentId: environment.id });
    dispatch({ type: "edit", id, text: sql });
    setView("code");
    void runner.run(id, environment, { sql, label: null }, {});
  };

  const askProvider = providerById(assistant.settings.providerId);
  const inCode = view === "code";
  const openLimit = (limit: "rowLimit" | "timeoutSeconds"): void => {
    setLimitAsked((current) => ({ limit, at: current.at + 1 }));
  };
  const editorAction = (action: "undo" | "redo" | "selectAll" | "cut" | "copy" | "paste") => () => {
    editorApi.current?.run(action);
  };
  /** The shell knows the address of each guide and opens it in the browser. */
  const openGuide = (guide: GuideId): void => {
    void client.openGuide({ guide }).then((answer) => {
      if (!answer.ok) toast("error", answer.error.message);
    });
  };
  const menus: readonly MenuGroup[] = [
    {
      label: "File",
      items: [
        { label: "New Tab", shortcut: "Ctrl+N", onSelect: newTab },
        { label: "Open…", shortcut: "Ctrl+O", onSelect: () => void files.openWithDialog() },
        { label: "Save", shortcut: "Ctrl+S", disabled: !inCode, onSelect: () => void files.save(active.id) },
        { label: "Save As…", shortcut: "Ctrl+Shift+S", disabled: !inCode, onSelect: () => void files.saveAs(active.id) },
        { label: "Save All", shortcut: "Ctrl+Alt+S", disabled: !inCode, onSelect: () => void saveAll() },
        { label: "Close Tab", shortcut: "Ctrl+W", disabled: !inCode, onSelect: () => { requestClose(active.id); } },
        { label: "Close All Tabs", shortcut: "Ctrl+Shift+W", disabled: !inCode, onSelect: requestCloseAll },
        { label: "Settings", onSelect: () => { setView("settings"); } },
        // Not window.close(): that skips the save that the shell does before it closes.
        { label: "Exit", shortcut: "Alt+F4", onSelect: () => void client.exitApp({}) },
      ],
    },
    {
      label: "Edit",
      items: [
        { label: "Undo", shortcut: "Ctrl+Z", disabled: !inCode, onSelect: editorAction("undo") },
        { label: "Redo", shortcut: "Ctrl+Y", disabled: !inCode, onSelect: editorAction("redo") },
        { label: "Cut", shortcut: "Ctrl+X", disabled: !inCode, onSelect: editorAction("cut") },
        { label: "Copy", shortcut: "Ctrl+C", disabled: !inCode, onSelect: editorAction("copy") },
        { label: "Paste", shortcut: "Ctrl+V", disabled: !inCode, onSelect: editorAction("paste") },
        { label: "Find", shortcut: "Ctrl+F", disabled: !inCode, onSelect: () => { openSearch("find"); } },
        { label: "Replace", shortcut: "Ctrl+H", disabled: !inCode, onSelect: () => { openSearch("replace"); } },
        { label: "Mark", shortcut: "Ctrl+M", disabled: !inCode, onSelect: () => { openSearch("mark"); } },
        { label: "Select All", shortcut: "Ctrl+A", disabled: !inCode, onSelect: editorAction("selectAll") },
        { label: "Format All / Selection", shortcut: "Shift+Alt+F", disabled: !inCode || active.text.trim() === "", onSelect: formatActive },
        { label: "Paste as IN List", disabled: !inCode, onSelect: () => void pasteInList() },
        { label: "Expand * to Columns", disabled: !inCode || active.text.trim() === "", onSelect: () => void expandStar() },
        {
          label: "Editor Settings…",
          onSelect: () => {
            setSettingsSection("editor");
            setView("settings");
          },
        },
      ],
    },
    {
      label: "View",
      items: [
        { label: "Toolbar", checked: prefs.preferences.showToolbar, onSelect: () => { setPref({ showToolbar: !prefs.preferences.showToolbar }); } },
        { label: "Word Wrap", checked: prefs.preferences.wordWrap, onSelect: () => { setPref({ wordWrap: !prefs.preferences.wordWrap }); } },
        { label: "Show Whitespace", checked: prefs.preferences.showWhitespace, onSelect: () => { setPref({ showWhitespace: !prefs.preferences.showWhitespace }); } },
        { label: "Indent Guides", checked: prefs.preferences.indentGuides, onSelect: () => { setPref({ indentGuides: !prefs.preferences.indentGuides }); } },
        { label: "Line Numbers", checked: prefs.preferences.lineNumbers, onSelect: () => { setPref({ lineNumbers: !prefs.preferences.lineNumbers }); } },
        { label: "Zoom In", shortcut: "Ctrl++", onSelect: () => { zoom(1); } },
        { label: "Zoom Out", shortcut: "Ctrl+-", onSelect: () => { zoom(-1); } },
      ],
    },
    {
      label: "Query",
      items: [
        { label: "Run", shortcut: "F5", disabled: !inCode || !canRun || running, onSelect: startRun },
        { label: "Stop", disabled: !inCode || !running, onSelect: () => { runner.stop(active.id); } },
        { label: "Set Row Limit…", disabled: !inCode, onSelect: () => { openLimit("rowLimit"); } },
        { label: "Set Timeout…", disabled: !inCode, onSelect: () => { openLimit("timeoutSeconds"); } },
        {
          label: "Browse Tables / Views…",
          onSelect: () => {
            setBrowseEnvironment(active.environmentId);
            setView("tables");
          },
        },
      ],
    },
    {
      label: "Help",
      items: [
        { label: "User Guide", onSelect: () => { openGuide("user_guide"); } },
        { label: "BI Publisher Setup", onSelect: () => { openGuide("bi_publisher_setup"); } },
        { label: "Keyboard Shortcuts…", startsGroup: true, onSelect: () => { setShortcutsOpen(true); } },
        { label: "About…", onSelect: () => { setAboutOpen(true); } },
      ],
    },
  ];
  const tool = (id: ToolButton["id"], label: string, onClick: () => void, extra: Partial<ToolButton> = {}): ToolButton => ({ id, label, onClick, disabled: !inCode, ...extra });
  const toolGroups: readonly (readonly ToolButton[])[] = [
    [
      tool("new", "New Tab", newTab, { shortcut: "Ctrl+N", disabled: false }),
      tool("open", "Open", () => void files.openWithDialog(), { shortcut: "Ctrl+O", disabled: false }),
      tool("save", "Save", () => void files.save(active.id), { shortcut: "Ctrl+S" }),
      tool("saveAs", "Save As", () => void files.saveAs(active.id), { shortcut: "Ctrl+Shift+S" }),
      tool("saveAll", "Save All", () => void saveAll(), { shortcut: "Ctrl+Alt+S" }),
      tool("close", "Close Tab", () => { requestClose(active.id); }, { shortcut: "Ctrl+W" }),
      tool("closeAll", "Close All Tabs", requestCloseAll, { shortcut: "Ctrl+Shift+W" }),
    ],
    [
      tool("cut", "Cut", editorAction("cut"), { shortcut: "Ctrl+X" }),
      tool("copy", "Copy", editorAction("copy"), { shortcut: "Ctrl+C" }),
      tool("paste", "Paste", editorAction("paste"), { shortcut: "Ctrl+V" }),
    ],
    [tool("undo", "Undo", editorAction("undo"), { shortcut: "Ctrl+Z" }), tool("redo", "Redo", editorAction("redo"), { shortcut: "Ctrl+Y" })],
    [tool("find", "Find", () => { openSearch("find"); }, { shortcut: "Ctrl+F" }), tool("replace", "Replace", () => { openSearch("replace"); }, { shortcut: "Ctrl+H" })],
    [tool("zoomIn", "Zoom In", () => { zoom(1); }, { shortcut: "Ctrl++" }), tool("zoomOut", "Zoom Out", () => { zoom(-1); }, { shortcut: "Ctrl+-" })],
    [
      tool("wordWrap", "Word Wrap", () => { setPref({ wordWrap: !prefs.preferences.wordWrap }); }, { pressed: prefs.preferences.wordWrap }),
      tool("whitespace", "Show Whitespace", () => { setPref({ showWhitespace: !prefs.preferences.showWhitespace }); }, { pressed: prefs.preferences.showWhitespace }),
      tool("indentGuides", "Indent Guides", () => { setPref({ indentGuides: !prefs.preferences.indentGuides }); }, { pressed: prefs.preferences.indentGuides }),
      tool("lineNumbers", "Line Numbers", () => { setPref({ lineNumbers: !prefs.preferences.lineNumbers }); }, { pressed: prefs.preferences.lineNumbers }),
    ],
  ];
  const title = view === "tables" ? "Tables and Views" : view === "settings" ? "Settings" : active.title;
  const connection = activeEnvironment === null ? "No environment chosen" : `Environment: ${environmentOptionLabel(activeEnvironment)}`;
  const indicator = view === "tables" ? `${formatCount(metadata.tables.length)} names saved` : message !== "" ? message : "";
  const autosaveState = autosaveStatus(documents.docs, active.id, persistence.autosave);

  /** Where the focus goes when the place it was in is gone. */
  const focusHome = (): void => {
    if (view === "code") editorApi.current?.focus();
    else focusRegion("page");
  };
  /** A menu closed: back to work, unless its command opened a dialog or Find, or another menu is open now. */
  const afterMenu = (): void => {
    window.setTimeout(() => {
      if (isDialogOpen() || document.querySelector("[role=menu]") !== null || document.querySelector(".pill-editor") !== null || document.activeElement?.closest(".search-card") != null) return;
      if (view === "code") editorApi.current?.focus();
    }, 0);
  };

  return (
    <FluentProvider theme={appTheme.fluentTheme} className="fluent-root" style={appTheme.variables}>
      <FocusHomeContext.Provider value={focusHome}>
      <div className="app">
      <TopBar menus={menus} title={title} onMenuClosed={afterMenu} />
      <Notices
        problems={problems}
        onDismiss={(text) => {
          setProblems((current) => removeNotice(current, text));
        }}
        leftovers={persistence.leftovers}
        onOpenLeftovers={() => {
          setView("code");
          void persistence.openLeftovers();
        }}
        onDismissLeftovers={persistence.dismissLeftovers}
      />
      <div className="body">
        <IconRail
          view={view}
          onSelect={(next) => {
            // Choosing Code while already in it shows or hides the panel.
            if (next === "code" && view === "code") setPanelOpen((open) => !open);
            else setView(next);
          }}
        />
        {view === "settings" ? (
          <main className="main" data-region="page">
            <SettingsView
              prefs={prefs}
              appTheme={appTheme}
              assistant={assistant}
              signIn={signIn}
              section={settingsSection}
              onSection={setSettingsSection}
              environments={environments}
              onChanged={() => {
                void reload();
              }}
            />
          </main>
        ) : null}
        {view === "tables" ? (
          <main className="main" data-region="page">
            <TablesView
              metadata={metadata}
              environments={environments.environments}
              environmentId={browseId}
              onEnvironment={setBrowseEnvironment}
              indent={prefs.preferences.formatIndent}
              onPreview={previewTable}
              onOpenEnvironments={() => {
                setSettingsSection("environments");
                setView("settings");
              }}
            />
          </main>
        ) : null}
        {view === "code" ? (
          <>
            <aside className="panel-region" aria-label="Side panel">
            {panelOpen ? (
              <>
              <SidePanel
                width={liveWidth ?? prefs.preferences.panelWidth}
                workspace={workspace.view}
                onOpenPath={(path) => void files.openPath(path)}
                onPin={() => void workspace.pin()}
                onUnpin={(path) => void workspace.unpin(path)}
                onClearRecent={() => void workspace.clearRecent()}
                metadata={metadata}
                environmentName={activeEnvironment?.name ?? null}
                onInsert={(text) => { editorApi.current?.insertText(text); }}
                onSelectAll={selectAllFrom}
                onOpenTables={() => {
                  setBrowseEnvironment(active.environmentId);
                  setView("tables");
                }}
                openDocuments={documents.docs.map((d) => ({ id: d.id, title: d.title, dirty: d.tab.hasUnsavedEdits }))}
                activeId={active.id}
                onSelect={(id) => {
                  dispatch({ type: "activate", id });
                }}
                onCollapse={() => {
                  setPanelOpen(false);
                }}
              />
              <Resizer
                orientation="vertical"
                label="Resize the side panel"
                value={liveWidth ?? prefs.preferences.panelWidth}
                min={PANEL_WIDTH_RANGE.min}
                max={PANEL_WIDTH_RANGE.max}
                onChange={setLiveWidth}
                onCommit={(next) => {
                  setLiveWidth(null);
                  setPref({ panelWidth: next });
                }}
              />
              </>
            ) : (
              <div className="panel-restore" data-region="panel">
                <button type="button" className="icon-button" aria-label="Show the panel" title="Show the panel" onClick={() => { setPanelOpen(true); }}>
                  <CollapseIcon open={false} />
                </button>
              </div>
            )}
            </aside>
            <main className="main">
              <h1 className="visually-hidden">{active.title}</h1>
              <TabStrip
                tabs={tabs}
                activeId={active.id}
                onSelect={(id) => {
                  dispatch({ type: "activate", id });
                }}
                onClose={requestClose}
                onNew={() => {
                  dispatch({ type: "new", id: crypto.randomUUID(), environmentId: newTabEnvironment() });
                }}
                onMove={(id, beforeId) => {
                  dispatch({ type: "move", id, beforeId });
                }}
              />
              <div className="document-panel" id={DOCUMENT_PANEL_ID} role="tabpanel" aria-labelledby={`tab-${active.id}`}>
              {prefs.preferences.showToolbar ? <IconToolbar groups={toolGroups} onHide={() => { setPref({ showToolbar: false }); }} /> : null}
              <Toolbar
                environments={environments.environments}
                selected={activeEnvironment}
                running={running}
                canRun={canRun}
                onSelect={(environmentId) => {
                  dispatch({ type: "setEnvironment", id: active.id, environmentId });
                }}
                onAddEnvironment={() => {
                  setSettingsSection("environments");
                  setView("settings");
                }}

                onRun={startRun}
                canFormat={active.text.trim() !== ""}
                onFormat={formatActive}
                onStop={() => {
                  runner.stop(active.id);
                }}
                rowLimit={prefs.preferences.rowLimit}
                timeoutSeconds={prefs.preferences.timeoutSeconds}
                rowLimitOverride={limitOverrides[active.id]?.rowLimit ?? null}
                timeoutOverride={limitOverrides[active.id]?.timeoutSeconds ?? null}
                onRowLimitOverride={(value) => { setOverride(active.id, "rowLimit", value); }}
                onTimeoutOverride={(value) => { setOverride(active.id, "timeoutSeconds", value); }}
                onAskAi={() => void askAi()}
                onPasteInList={() => void pasteInList()}
                onExpandStar={() => void expandStar()}
                providerName={askProvider.name}
                limitAsked={limitAsked}
              />
              <Workspace
                banner={<FileBanner tab={active.tab} hasText={active.text !== ""} onReload={() => void files.reload(active.id)} onKeepMine={() => { if (active.filePath !== null) void persistence.keepMine(active.id, active.filePath); }} />}
                environment={activeEnvironment}
                environments={environments.environments}
                onUseHistory={(sql, environmentId) => {
                  const id = crypto.randomUUID();
                  const known = environments.environments.some((e) => e.id === environmentId);
                  dispatch({ type: "new", id, environmentId: known ? environmentId : active.environmentId });
                  dispatch({ type: "edit", id, text: sql });
                }}
                run={activeRun}
                ownFetch={activeRun.status === "running" && !applyRowLimit(activeRun.query.sql, prefs.preferences.rowLimit).limited}
                resultsHeight={prefs.preferences.resultsHeight}
                onResultsHeight={(height) => { setPref({ resultsHeight: height }); }}
                rowLimit={limitsInUse[active.id]?.rowLimit ?? prefs.preferences.rowLimit}
                timeoutSeconds={limitsInUse[active.id]?.timeoutSeconds ?? prefs.preferences.timeoutSeconds}
                docId={active.id}
                title={active.title}
                view={activeView}
                onView={(next) => {
                  setViews((current) => ({ ...current, [active.id]: next }));
                }}
                editor={
                  <>
                  <EditorPane
                    onMark={() => { openSearchRef.current("mark"); }}
                    docs={documents.docs}
                    activeId={active.id}
                    theme={appTheme.theme.monacoTheme}
                    look={look}
                    onEdit={(id, text) => {
                      dispatch({ type: "edit", id, text });
                    }}
                    onRun={() => {
                      startRunRef.current();
                    }}
                    onView={(id, view) => {
                      dispatch({ type: "view", id, view });
                    }}
                    onFormat={() => {
                      formatRef.current();
                    }}
                    readClipboard={async () => {
                      const answer = await client.readClipboard({});
                      return answer.ok ? answer.value.text : "";
                    }}
                    suggest={suggest}
                    apiRef={editorApi}
                  />
                  {searchOpened > 0 && editorApi.current !== null ? <SearchCard search={editorApi.current.search} state={searchState} onState={setSearchState} opened={searchOpened} message={searchMessage} onClose={closeSearch} /> : null}
                  </>
                }
              />
              </div>
            </main>
          </>
        ) : null}
      </div>
      <StatusBar connection={connection} indicator={indicator} autosave={view === "code" || autosaveState === "failed" ? autosaveState : "none"} showEditorStats={view === "code"} />
      {aboutOpen ? <AboutDialog onClose={() => { setAboutOpen(false); }} /> : null}
      {shortcutsOpen ? <ShortcutsDialog onClose={() => { setShortcutsOpen(false); }} /> : null}
      {question !== null ? (
        <AskAiDialog
          providerName={askProvider.name}
          inAddress={askProvider.id === "custom" || askProvider.template !== null}
          firstTime={!assistant.settings.acknowledged}
          question={question}
          onCancel={() => {
            setQuestion(null);
          }}
          onChangeProvider={() => {
            setQuestion(null);
            setSettingsSection("assistant");
            setView("settings");
          }}
          onSend={(text) => {
            setQuestion(null);
            void sendQuestion(text);
          }}
        />
      ) : null}
      {signInQuestion !== null ? (
        <ConfirmDialog
          title={signInQuestion.ended ? "Your sign-in has ended" : "Sign in to run this query"}
          message={[
            signInQuestion.ended
              ? `BI Publisher no longer accepts your browser sign-in (SSO) for "${signInQuestion.environment.name}". An organization can end a sign-in after some time. Your query was not the cause.`
              : `You are not signed in to "${signInQuestion.environment.name}". SQL Sight keeps a browser sign-in (SSO) only while it is open.`,
            "Sign in on your organization's login page. SQL Sight then runs the query.",
          ]}
          confirmLabel="Sign in and run"
          cancelLabel="Cancel"
          confirmIsMain
          onCancel={() => { setSignInQuestion(null); }}
          onConfirm={() => void signInAndRun(signInQuestion)}
        />
      ) : null}
      {files.overwriteFor !== null ? (
        <ConfirmDialog
          title="Replace the file on disk?"
          message="Another program changed or deleted this file. If you save, your text replaces it."
          confirmLabel="Replace the file"
          cancelLabel="Cancel"
          onCancel={files.cancelOverwrite}
          onConfirm={files.confirmOverwrite}
        />
      ) : null}
      {bindPromptFor !== null && bindDoc !== undefined && environmentOf(bindDoc.environmentId) !== null ? (
        <BindDialog
          // A fresh form each time the prompt opens.
          key={bindDoc.id}
          sql={bindPromptFor.query.sql}
          initial={syncFields(bindPromptFor.query.sql, bindDoc.binds)}
          onCancel={() => {
            setBindPromptFor(null);
          }}
          onRun={(binds, fields) => {
            const env = environmentOf(bindDoc.environmentId);
            setBindPromptFor(null);
            // The values of the other statements in the tab are kept too.
            dispatch({ type: "setBinds", id: bindDoc.id, binds: syncFields(bindDoc.text, { ...bindDoc.binds, ...fields }) });
            if (env !== null) void runOn(bindDoc.id, env, bindPromptFor.query, binds);
          }}
        />
      ) : null}
      {confirmCloseAll ? (
        <SaveChangesDialog
          title="Save your changes before you close all tabs?"
          message="Some tabs have text that is not saved to a file. If you do not save, SQL Sight deletes that text."
          saveLabel="Save all"
          onCancel={() => {
            setConfirmCloseAll(false);
          }}
          onDiscard={() => {
            setConfirmCloseAll(false);
            closeAllNow();
          }}
          onSave={() => {
            setConfirmCloseAll(false);
            void saveAndClose(documents.docs.map((d) => d.id));
          }}
        />
      ) : null}
      {exitQuestion !== null ? (
        <SaveChangesDialog
          title={changedFiles.length === 1 ? `Save ${changedFiles[0]?.title ?? "the file"} before you exit?` : `Save ${String(changedFiles.length)} files before you exit?`}
          message={`${changedFiles.length === 1 ? "This file has" : `${changedFiles.map((d) => d.title).join(", ")} have`} changes that are not saved. If you exit without saving, the ${changedFiles.length === 1 ? "file does" : "files do"} not change. SQL Sight keeps your changes and shows them at the next start.`}
          saveLabel={changedFiles.length === 1 ? "Save" : "Save all"}
          discardLabel="Exit without saving"
          onCancel={() => { answerExit(false); }}
          onDiscard={() => { answerExit(true); }}
          onSave={() => void saveFilesAndExit()}
        />
      ) : null}
      {closeDoc !== undefined ? (
        <SaveChangesDialog
          title={`Save ${closeDoc.title} before you close it?`}
          message={closeDoc.filePath === null ? "This text is not in a file. If you do not save, SQL Sight deletes it." : "If you do not save, SQL Sight deletes the changes since your last save."}
          saveLabel="Save"
          onCancel={() => {
            setConfirmCloseFor(null);
          }}
          onDiscard={() => {
            setConfirmCloseFor(null);
            closeNow(closeDoc.id);
          }}
          onSave={() => {
            setConfirmCloseFor(null);
            void saveAndClose([closeDoc.id]);
          }}
        />
      ) : null}
      </div>
      {/* Outside .app on purpose: the toast layer copies the provider's class, and must not pick up the page layout. */}
      <AppToaster />
      <MetadataProgressToast metadata={metadata} />
      </FocusHomeContext.Provider>
    </FluentProvider>
  );
}
