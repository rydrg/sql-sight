/** The keys of the app, for Help, Keyboard Shortcuts. */

export interface Shortcut {
  readonly keys: string;
  readonly does: string;
}
export interface ShortcutGroup {
  readonly title: string;
  readonly shortcuts: readonly Shortcut[];
}

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: "Editor",
    shortcuts: [
      { keys: "F5 or Ctrl+Enter", does: "Run the selected text, or the statement at the cursor" },
      { keys: "Shift+Alt+F", does: "Format the query or the selection (in the editor)" },
      { keys: "Ctrl+F", does: "Find" },
      { keys: "Ctrl+H", does: "Replace" },
      { keys: "Ctrl+M", does: "Mark" },
      { keys: "F3 and Shift+F3", does: "Go to the next or previous match" },
      { keys: "Ctrl++ and Ctrl+-", does: "Make the text of the editor larger or smaller" },
    ],
  },
  {
    title: "Results",
    shortcuts: [
      { keys: "Arrow keys", does: "Go to a different cell. From the first row, Up goes to the column names" },
      { keys: "Enter", does: "On a column name: sort by that column" },
      { keys: "Page Up and Page Down", does: "Move one page of rows" },
      { keys: "Home and End", does: "Go to the first or last column. With Ctrl: also the first or last row" },
      { keys: "Ctrl+C", does: "Copy the cell" },
      { keys: "Alt+Left and Alt+Right", does: "Make the column narrower or wider" },
      { keys: "Shift+Tab", does: "Go to the filter, Copy and Export buttons" },
    ],
  },
  {
    title: "Window Management",
    shortcuts: [
      { keys: "F6", does: "Go to the next area: side panel, query toolbar, editor, results, status bar" },
      { keys: "Shift+F6", does: "Go to the previous area" },
      { keys: "Tab", does: "In the editor: indent. In all other areas: go to the next control" },
      { keys: "Arrow keys", does: "Go to the next tab or list item. In the list of tables, Right shows the columns" },
      { keys: "Shift+F10", does: "Open the menu of a table or an environment" },
      { keys: "Alt", does: "Go to the menus. Then type the underlined letter of a menu, and of a command" },
      { keys: "Alt+F, Alt+E, Alt+V, Alt+Q, Alt+H", does: "Open the File, Edit, View, Query or Help menu" },
      { keys: "Escape", does: "Close a menu, a dialog or Find" },
      { keys: "Ctrl+N", does: "New tab" },
      { keys: "Ctrl+O", does: "Open a file" },
      { keys: "Ctrl+S", does: "Save" },
      { keys: "Ctrl+Shift+S", does: "Save as" },
      { keys: "Ctrl+Alt+S", does: "Save all" },
      { keys: "Ctrl+Tab and Ctrl+Shift+Tab", does: "Go to the next or previous tab" },
      { keys: "Ctrl+W", does: "Close the tab" },
      { keys: "Ctrl+Shift+W", does: "Close all tabs" },
      { keys: "Ctrl+Shift+Page Up and Page Down", does: "Move the tab to the left or right" },
    ],
  },
];
