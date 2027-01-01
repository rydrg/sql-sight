/**
 * The open documents (tabs): their text, environment, dirty state and the bind
 * values last used. A pure reducer, so every rule here is tested without a window.
 *
 * Result rows are not kept here; they live with the run state and only in memory.
 */

import type { SessionState, TabView } from "../../core/ipc/contracts";
import { NEW_UNTITLED_TAB, openedFileTab, reduceTab } from "../../core/state/tab";
import type { TabState } from "../../core/state/tab";
import type { BindFields } from "./bindForm";

export interface Doc {
  readonly id: string;
  readonly title: string;
  readonly text: string;
  /** The environment chosen for this tab, or null when none is chosen yet. */
  readonly environmentId: string | null;
  readonly tab: TabState;
  /** The path of the file on disk, or null for an Untitled tab. */
  readonly filePath: string | null;
  readonly binds: BindFields;
  /**
   * Counts the times the text was replaced from outside the editor (reload from disk).
   * The editor re-reads the text when this changes; normal typing never changes it.
   */
  readonly revision: number;
  /** Cursor and scroll, kept for the next start. Null until the editor has reported one. */
  readonly view: TabView | null;
}

export interface DocumentsState {
  readonly docs: readonly Doc[];
  readonly activeId: string;
  /** Next number for "Untitled-N". Never reused, so two tabs cannot share a name. */
  readonly nextUntitled: number;
}

export type DocumentsAction =
  | { readonly type: "new"; readonly id: string; readonly environmentId: string | null }
  | { readonly type: "close"; readonly id: string; /** Used only when the last tab is closed. */ readonly replacementId: string }
  | { readonly type: "activate"; readonly id: string }
  /** The editor reports where the cursor and scroll are. Not an edit: the tab stays clean. */
  | { readonly type: "view"; readonly id: string; readonly view: TabView }
  /** Move a tab to just before another tab, or to the end when `beforeId` is null. The active tab stays the active tab. */
  | { readonly type: "move"; readonly id: string; readonly beforeId: string | null }
  | { readonly type: "edit"; readonly id: string; readonly text: string }
  | { readonly type: "setEnvironment"; readonly id: string; readonly environmentId: string | null }
  /** New text from the app (Format, a table's SELECT): replaces the text, counts as an edit, and the editor loads it as one undoable step. */
  | { readonly type: "replace"; readonly id: string; readonly text: string }
  | { readonly type: "setBinds"; readonly id: string; readonly binds: BindFields }
  /** Open a file in a tab. A file that is already open is just shown. An untouched empty Untitled tab is replaced. */
  | { readonly type: "open"; readonly id: string; readonly path: string; readonly text: string; readonly environmentId: string | null }
  /** Add tabs made from autosave copies that no tab was using. */
  | { readonly type: "recover"; readonly docs: readonly Doc[] }
  /** A file that could not be read before gave its text now. */
  | { readonly type: "readAgain"; readonly id: string; readonly text: string }
  /** Put back tabs from the last session. */
  | { readonly type: "restore"; readonly docs: readonly Doc[]; readonly activeId: string }
  /** The tab was written to `path`. `savedText` is what was written; typing since then keeps the tab unsaved. */
  | { readonly type: "saved"; readonly id: string; readonly path: string; readonly savedText: string }
  /** The disk version replaced the text. */
  | { readonly type: "reloaded"; readonly id: string; readonly text: string }
  | { readonly type: "external"; readonly id: string; readonly kind: "modified" | "deleted" }
  | { readonly type: "keepMine"; readonly id: string };

function untitled(id: string, number: number, environmentId: string | null): Doc {
  return { id, title: `Untitled-${String(number)}`, text: "", environmentId, tab: NEW_UNTITLED_TAB, filePath: null, binds: {}, revision: 0, view: null };
}

export function initialDocuments(id: string): DocumentsState {
  return { docs: [untitled(id, 1, null)], activeId: id, nextUntitled: 2 };
}

/**
 * What a save must do first. "refuse": nobody has seen the text of this file, so it is not replaced.
 * "ask": the file changed or is gone, so the person must agree first.
 */
export function beforeSave(doc: Pick<Doc, "filePath" | "tab">, options: { readonly asNew: boolean; readonly overwrite: boolean }): "write" | "ask" | "refuse" {
  if (options.asNew) return "write";
  if (doc.tab.status === "unreadable") return "refuse";
  const flagged = doc.tab.status === "external_modified" || doc.tab.status === "external_deleted";
  return doc.filePath !== null && flagged && !options.overwrite ? "ask" : "write";
}

/** True when closing the tab would lose text the person typed. */
export function needsCloseConfirm(doc: Doc): boolean {
  return doc.tab.hasUnsavedEdits && doc.text.trim() !== "";
}

/** True when the file of this tab does not have the text of the tab. The app asks about these before it closes; Untitled tabs come back by themselves. */
export const isChangedFile = (doc: Doc): boolean => doc.filePath !== null && doc.tab.hasUnsavedEdits;

/** After a save: can this tab close and lose nothing? Text typed while the file was written is not in the file. */
export function safeToClose(doc: Doc, savedText: string | undefined): boolean {
  return !needsCloseConfirm(doc) || doc.text === savedText;
}

/** The last part of a path: "C:\\q\\a.sql" gives "a.sql". */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf("\\") + 1);
}

const samePath = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** The next "Untitled-N" number after the ones in use. */
export function nextUntitledNumber(docs: readonly Doc[]): number {
  let highest = 0;
  for (const doc of docs) {
    const match = /^Untitled-(\d+)$/.exec(doc.title);
    if (match?.[1] !== undefined) highest = Math.max(highest, Number(match[1]));
  }
  return highest + 1;
}

/** The open tabs, without the untouched empty Untitled tab the app starts with. */
function withoutBlank(docs: readonly Doc[]): readonly Doc[] {
  const [only] = docs;
  return docs.length === 1 && only !== undefined && only.filePath === null && only.text === "" && !only.tab.hasUnsavedEdits ? [] : docs;
}

function update(state: DocumentsState, id: string, change: (doc: Doc) => Doc): DocumentsState {
  const old = state.docs.find((d) => d.id === id);
  if (old === undefined) return state;
  const changed = change(old);
  // An unchanged tab returns the same state, so nothing re-renders for nothing.
  return changed === old ? state : { ...state, docs: state.docs.map((d) => (d.id === id ? changed : d)) };
}

export function documentsReducer(state: DocumentsState, action: DocumentsAction): DocumentsState {
  switch (action.type) {
    case "new": {
      if (state.docs.some((d) => d.id === action.id)) return state;
      const doc = untitled(action.id, state.nextUntitled, action.environmentId);
      return { docs: [...state.docs, doc], activeId: doc.id, nextUntitled: state.nextUntitled + 1 };
    }
    case "close": {
      const index = state.docs.findIndex((d) => d.id === action.id);
      if (index < 0) return state;
      const remaining = state.docs.filter((d) => d.id !== action.id);
      if (remaining.length === 0) {
        const doc = untitled(action.replacementId, state.nextUntitled, null);
        return { docs: [doc], activeId: doc.id, nextUntitled: state.nextUntitled + 1 };
      }
      if (state.activeId !== action.id) return { ...state, docs: remaining };
      // The tab to the right takes over, or the one to the left when the last tab closed.
      const next = remaining[Math.min(index, remaining.length - 1)];
      return { ...state, docs: remaining, activeId: next?.id ?? state.activeId };
    }
    case "move": {
      const moving = state.docs.find((d) => d.id === action.id);
      if (moving === undefined || action.beforeId === action.id) return state;
      const others = state.docs.filter((d) => d.id !== action.id);
      const at = action.beforeId === null ? others.length : others.findIndex((d) => d.id === action.beforeId);
      if (at < 0) return state;
      const docs = [...others.slice(0, at), moving, ...others.slice(at)];
      return docs.every((d, i) => d === state.docs[i]) ? state : { ...state, docs };
    }
    case "view":
      return update(state, action.id, (d) => (d.view !== null && d.view.line === action.view.line && d.view.column === action.view.column && d.view.scrollTop === action.view.scrollTop ? d : { ...d, view: action.view }));
    case "activate":
      return state.docs.some((d) => d.id === action.id) ? { ...state, activeId: action.id } : state;
    case "edit":
      return update(state, action.id, (d) => {
        if (d.text === action.text) return d;
        return { ...d, text: action.text, tab: reduceTab(d.tab, { type: "edit" }).state };
      });
    case "setEnvironment":
      return update(state, action.id, (d) => ({ ...d, environmentId: action.environmentId }));
    case "replace":
      return update(state, action.id, (d) => {
        if (d.text === action.text) return d;
        return { ...d, text: action.text, revision: d.revision + 1, tab: reduceTab(d.tab, { type: "edit" }).state };
      });
    case "setBinds":
      return update(state, action.id, (d) => ({ ...d, binds: action.binds }));
    case "open": {
      const existing = state.docs.find((d) => d.filePath !== null && samePath(d.filePath, action.path));
      if (existing !== undefined) return { ...state, activeId: existing.id };
      const doc: Doc = { id: action.id, title: baseName(action.path), text: action.text, environmentId: action.environmentId, tab: openedFileTab, filePath: action.path, binds: {}, revision: 0, view: null };
      return { ...state, docs: [...withoutBlank(state.docs), doc], activeId: doc.id };
    }
    case "recover": {
      const [first] = action.docs;
      if (first === undefined) return state;
      let next = state.nextUntitled;
      const docs = action.docs.map((d) => {
        if (d.filePath !== null) return d;
        next += 1;
        return { ...d, title: `Untitled-${String(next - 1)}` };
      });
      return { docs: [...withoutBlank(state.docs), ...docs], activeId: first.id, nextUntitled: next };
    }
    case "readAgain":
      return update(state, action.id, (d) => {
        const moved = reduceTab(d.tab, { type: "read_again" });
        if (!moved.accepted) return d;
        if (d.text === action.text) return { ...d, tab: openedFileTab };
        return d.tab.hasUnsavedEdits ? { ...d, tab: moved.state } : { ...d, text: action.text, tab: moved.state, revision: d.revision + 1 };
      });
    case "restore": {
      if (action.docs.length === 0) return state;
      const active = action.docs.some((d) => d.id === action.activeId) ? action.activeId : (action.docs[0]?.id ?? state.activeId);
      let next = Math.max(state.nextUntitled, nextUntitledNumber(action.docs));
      // Text typed before the restore was ready is kept, under a number that is free.
      const typed = state.docs.filter(needsAutosave).map((d) => {
        next += 1;
        return d.filePath === null ? { ...d, title: `Untitled-${String(next - 1)}` } : d;
      });
      return { docs: [...action.docs, ...typed], activeId: typed.some((d) => d.id === state.activeId) ? state.activeId : active, nextUntitled: next };
    }
    case "saved":
      return update(state, action.id, (d) => {
        const sameFile = d.filePath !== null && samePath(d.filePath, action.path);
        const flagged = d.tab.status === "external_modified" || d.tab.status === "external_deleted";
        const event = !sameFile || d.tab.status === "unreadable" ? "save_as" : flagged ? "overwrite" : "save";
        let tab = reduceTab(d.tab, { type: event }).state;
        // Typing that happened while the file was being written is not saved yet.
        if (d.text !== action.savedText) tab = reduceTab(tab, { type: "edit" }).state;
        return { ...d, filePath: action.path, title: baseName(action.path), tab };
      });
    case "reloaded":
      return update(state, action.id, (d) => {
        const moved = reduceTab(d.tab, { type: "reload" });
        return moved.accepted ? { ...d, text: action.text, tab: moved.state, revision: d.revision + 1 } : d;
      });
    case "external":
      return update(state, action.id, (d) => {
        const moved = reduceTab(d.tab, { type: action.kind === "modified" ? "external_change" : "external_delete" });
        return moved.accepted ? { ...d, tab: moved.state } : d;
      });
    case "keepMine":
      return update(state, action.id, (d) => {
        const moved = reduceTab(d.tab, { type: "keep_mine" });
        return moved.accepted ? { ...d, tab: moved.state } : d;
      });
  }
}

// ---- Session restore and autosave planning ----

/** What reading a tab's file gave when the session was restored. */
export type DiskState = { readonly kind: "text"; readonly text: string } | { readonly kind: "missing" } | { readonly kind: "unreadable" };

/**
 * Rebuild one tab from the saved session. Unsaved text found in autosave wins over
 * the file, so a crash loses nothing; a file that is gone (or `disk` is null) is shown
 * as deleted, and one that could not be read as unreadable, with whatever text autosave
 * has. `fileChanged`: the file is not the version the unsaved text was made from.
 */
export function restoreDoc(tab: SessionState["tabs"][number], disk: DiskState | null, autosave: string | null, fileChanged = false): Doc {
  const base = { id: tab.id, title: tab.title, environmentId: tab.environmentId, binds: {}, revision: 0, view: tab.view ?? null };
  if (tab.filePath === null) {
    const text = autosave ?? "";
    const state = text === "" ? NEW_UNTITLED_TAB : reduceTab(NEW_UNTITLED_TAB, { type: "edit" }).state;
    return { ...base, title: tab.title, text, tab: state, filePath: null };
  }
  const title = baseName(tab.filePath);
  const found = disk ?? { kind: "missing" as const };
  if (found.kind !== "text") {
    let state = reduceTab(openedFileTab, { type: found.kind === "missing" ? "external_delete" : "read_failed" }).state;
    if (autosave !== null) state = reduceTab(state, { type: "edit" }).state;
    return { ...base, title, text: autosave ?? "", tab: state, filePath: tab.filePath };
  }
  if (autosave !== null && autosave !== found.text) {
    let state = reduceTab(openedFileTab, { type: "edit" }).state;
    if (fileChanged) state = reduceTab(state, { type: "external_change" }).state;
    return { ...base, title, text: autosave, tab: state, filePath: tab.filePath };
  }
  return { ...base, title, text: found.text, tab: openedFileTab, filePath: tab.filePath };
}

/** The session file's view of the open tabs: ids, names, paths and environments. Never text or results. */
export function sessionFromDocs(state: DocumentsState): SessionState {
  return {
    schemaVersion: 1,
    activeTabId: state.activeId,
    tabs: state.docs.map((d) => ({ id: d.id, title: d.title.slice(0, 120), filePath: d.filePath, environmentId: d.environmentId, ...(d.view === null ? {} : { view: d.view }) })),
  };
}

export type AutosaveStep = { readonly type: "write"; readonly docId: string; readonly kind: "untitled" | "edit"; readonly text: string; readonly filePath: string | null } | { readonly type: "clear"; readonly docId: string };

/**
 * What the autosave copies should do now. A tab with unsaved text gets a copy
 * (once per distinct text); a tab that is saved, empty or closed loses the copy it had.
 * `written` is the text last written for each tab.
 */
export function planAutosave(docs: readonly Doc[], written: ReadonlyMap<string, string>): AutosaveStep[] {
  const steps: AutosaveStep[] = [];
  const open = new Set(docs.map((d) => d.id));
  // A tab that was closed takes its copy with it.
  for (const id of written.keys()) if (!open.has(id)) steps.push({ type: "clear", docId: id });
  for (const doc of docs) {
    const needsCopy = needsAutosave(doc);
    if (needsCopy && written.get(doc.id) !== doc.text) steps.push({ type: "write", docId: doc.id, kind: doc.tab.hasFile ? "edit" : "untitled", text: doc.text, filePath: doc.filePath });
    else if (!needsCopy && written.has(doc.id)) steps.push({ type: "clear", docId: doc.id });
  }
  return steps;
}

/** Does this tab hold text that is nowhere else? */
export const needsAutosave = (doc: Doc): boolean => doc.tab.hasUnsavedEdits && doc.text !== "";

/** What the autosave writer has done so far: the text it wrote for each tab, and the tabs whose last write failed. */
export interface AutosaveProgress {
  readonly written: ReadonlyMap<string, string>;
  readonly failed: ReadonlySet<string>;
}
export type AutosaveStatus = "none" | "saving" | "saved" | "failed";

/**
 * What to say about autosave. A failure in any tab counts until that text is written, saved to a file or
 * closed; otherwise the answer is about the active tab. "saved" means exactly the text on screen was written.
 */
export function autosaveStatus(docs: readonly Doc[], activeId: string, progress: AutosaveProgress): AutosaveStatus {
  const waiting = (doc: Doc): boolean => needsAutosave(doc) && progress.written.get(doc.id) !== doc.text;
  if (docs.some((d) => progress.failed.has(d.id) && waiting(d))) return "failed";
  const active = docs.find((d) => d.id === activeId);
  if (active === undefined || !needsAutosave(active)) return "none";
  return waiting(active) ? "saving" : "saved";
}
