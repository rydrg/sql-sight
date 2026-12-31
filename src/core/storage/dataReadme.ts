/**
 * README.txt for the data folder: what each file is, what is never stored, and what is
 * safe to delete. Written once when the folder is first used and never overwritten, so a
 * person can add their own notes. Plain ASCII with Windows line endings, for Notepad.
 */

import type { FileSystemPort } from "./ports";

export const DATA_README_FILE = "README.txt";

const LINES: readonly string[] = [
  "SQL Sight data folder",
  "=====================",
  "",
  "This folder holds the files SQL Sight keeps on this computer. Nothing here is",
  "sent anywhere. You can back it up or copy it to another computer; close the app first.",
  "",
  "Settings and lists",
  "  preferences.json       Editor, format, window and other settings.",
  "  settings.json          Pinned folders and recent files.",
  "  environments.json      Your environments: name, type, address, report path and",
  "                         sign-in method. Passwords are NOT in this file.",
  "  assistant-settings.json  Which assistant the Ask AI button opens.",
  "  history-settings.json  History switch and limits.",
  "  window.json            Size and position of the window.",
  "  config\\themes\\         Theme files (JSON). example.json is a template to copy.",
  "",
  "Your work",
  "  session.json           Which tabs were open, with the cursor and scroll position.",
  "                         session.json.bak1 to .bak5 are older copies.",
  "  autosave\\untitled\\     Text of Untitled tabs that were not saved.",
  "  autosave\\edits\\        Unsaved changes to saved files. The saved file itself only",
  "                         changes when you press Save. A .base.json file beside a copy",
  "                         holds the path, date and size of the file it belongs to.",
  "  history.db             Queries you ran: text, environment, time, row count and",
  "                         duration. A tab's entries are removed when the tab closes.",
  "                         history.db-wal and history.db-shm belong to it.",
  "",
  "Caches and logs (safe to delete)",
  "  metadata\\              Table and view names for autocomplete and browsing.",
  "  browser\\               Files of the built-in browser engine. Close the app before you",
  "                         delete them.",
  "  logs\\diagnostics.log   Only if the diagnostic log is on. Sign-in steps and requests",
  "                         to BI Publisher (address, status, size, time).",
  "",
  "Never stored here",
  "  - Passwords. They are in Windows Credential Manager, one entry per environment.",
  "  - Sign-in cookies and tokens. They stay in memory.",
  "  - Query results. Rows are written to disk only when you export them.",
  "",
  "Where this folder is chosen (first match wins)",
  "  1. The --data-dir command-line option.",
  "  2. The SQLSIGHT_DATA_DIR environment variable.",
  "  3. A folder named data beside SQLSight.exe (portable use).",
  "  4. %LOCALAPPDATA%\\SQLSight",
];

export const DATA_README_TEXT = `${LINES.join("\r\n")}\r\n`;

/** Write README.txt if it is not there. Never throws: the note is a courtesy, not needed to run. */
export async function ensureDataReadme(fs: FileSystemPort, dataDir: string): Promise<void> {
  const path = `${dataDir.replace(/[\\/]+$/, "")}\\${DATA_README_FILE}`;
  try {
    if (!(await fs.exists(path))) await fs.writeTextSynced(path, DATA_README_TEXT);
  } catch {
    // A folder that cannot be written to is reported elsewhere, when something that matters fails.
  }
}
