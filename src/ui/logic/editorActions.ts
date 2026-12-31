/** The Edit menu and toolbar actions, and the Monaco action or command each one runs. */

export type EditorAction = "undo" | "redo" | "selectAll" | "cut" | "copy" | "paste";

/** Find, Replace and Mark are not here: the app has its own card for them (SearchCard). Cut, copy and paste are not here: the app does those itself, through the clipboard. */
export const EDITOR_ACTION_IDS = {
  undo: "undo",
  redo: "redo",
  selectAll: "editor.action.selectAll",
} as const satisfies Partial<Record<EditorAction, string>>;

/** Commands the Tab and Shift+Tab keys run. */
export const TAB_COMMAND_IDS = { indent: "tab", outdent: "outdent" } as const;
