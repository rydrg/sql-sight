/**
 * Editor tab state machine: clean, dirty, external_modified, external_deleted, unreadable.
 * A pure reducer.
 *
 * A file changed or removed outside the app is flagged, never silently
 * overwritten: a normal save is refused until the user chooses to reload the
 * disk version, keep their own text, or overwrite on purpose. A file that could
 * not be read cannot be overwritten at all: nobody has seen what is in it.
 */

export type TabStatus = "clean" | "dirty" | "external_modified" | "external_deleted" | "unreadable";

export interface TabState {
  readonly status: TabStatus;
  /** False for an untitled tab that has never been saved to a file. */
  readonly hasFile: boolean;
  /** The editor holds text that is not on disk, whatever the status. */
  readonly hasUnsavedEdits: boolean;
}

export type TabEvent =
  | { readonly type: "edit" }
  /** Normal save to the tab's own file. */
  | { readonly type: "save" }
  /** Save to a newly chosen file (Save As, or the first save of an untitled tab). */
  | { readonly type: "save_as" }
  /** The user confirmed overwriting a file that changed or disappeared. */
  | { readonly type: "overwrite" }
  /** The file changed on disk. */
  | { readonly type: "external_change" }
  /** The file was deleted or moved on disk. */
  | { readonly type: "external_delete" }
  /** The file exists, but its text could not be read. */
  | { readonly type: "read_failed" }
  /** An unreadable file could be read after all. */
  | { readonly type: "read_again" }
  /** The user chose to load the disk version and drop their edits. */
  | { readonly type: "reload" }
  /** The user chose to keep the editor text; it counts as unsaved. */
  | { readonly type: "keep_mine" };

export const NEW_UNTITLED_TAB: TabState = { status: "clean", hasFile: false, hasUnsavedEdits: false };
export const openedFileTab: TabState = { status: "clean", hasFile: true, hasUnsavedEdits: false };

export interface TabTransition {
  readonly state: TabState;
  readonly accepted: boolean;
}

export function reduceTab(state: TabState, event: TabEvent): TabTransition {
  const accept = (next: TabState): TabTransition => ({ state: next, accepted: true });
  const reject = (): TabTransition => ({ state, accepted: false });
  const flagged = state.status === "external_modified" || state.status === "external_deleted";
  const saved: TabState = { status: "clean", hasFile: true, hasUnsavedEdits: false };

  switch (event.type) {
    case "edit":
      return accept({ ...state, status: state.status === "clean" ? "dirty" : state.status, hasUnsavedEdits: true });
    case "save":
      return canSave(state) ? accept(saved) : reject();
    case "save_as":
      return accept(saved);
    case "overwrite":
      return state.hasFile && flagged ? accept(saved) : reject();
    case "external_change":
      if (!state.hasFile || state.status === "external_modified" || state.status === "unreadable") return reject();
      return accept({ ...state, status: "external_modified" });
    case "external_delete":
      if (!state.hasFile || state.status === "external_deleted") return reject();
      return accept({ ...state, status: "external_deleted" });
    case "read_failed":
      return state.hasFile ? accept({ ...state, status: "unreadable" }) : reject();
    case "read_again":
      if (state.status !== "unreadable") return reject();
      // Text typed without seeing the file must not replace it unasked.
      return accept(state.hasUnsavedEdits ? { ...state, status: "external_modified" } : saved);
    case "reload":
      return state.status === "external_modified" ? accept({ status: "clean", hasFile: true, hasUnsavedEdits: false }) : reject();
    case "keep_mine":
      return flagged ? accept({ status: "dirty", hasFile: true, hasUnsavedEdits: true }) : reject();
  }
}

/** Closing needs a prompt when there is anything unsaved or the file is out of step with disk. */
export function needsClosePrompt(state: TabState): boolean {
  return state.hasUnsavedEdits || state.status !== "clean";
}

/** Whether a normal Save may write to the tab's file. */
export function canSave(state: TabState): boolean {
  return state.hasFile && (state.status === "clean" || state.status === "dirty");
}
