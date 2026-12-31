/**
 * Custom themes: one JSON file per theme in <data>\config\themes. A file that is not
 * valid is skipped (the app falls back to Light if it was the chosen one). Files are
 * The app only reads them; people add or edit them by hand.
 */

import { BUILT_IN_THEMES } from "../core/themes/theme";
import { parseThemeText, themeFileText } from "../core/themes/themeFile";
import type { ThemeFile } from "../core/themes/theme";
import type { FileSystemPort } from "../core/storage/ports";

/** The sample theme left in the folder. It is a template to copy: it is never listed or used. */
export const EXAMPLE_THEME_FILE = "example.json";
const EXAMPLE_THEME: ThemeFile = {
  schemaVersion: 1,
  id: "example",
  name: "Example",
  base: "light",
  monacoTheme: "vs",
  chrome: { titleBarBg: "#0F6CBD", titleBarFg: "#FFFFFF", railBg: "#EEF3F8", askAiBg: "#C2410C", askAiFg: "#FFFFFF" },
  brandAccent: "#0F6CBD",
  fluentOverrides: { colorBrandBackground: "#0F6CBD", colorNeutralBackground1: "#FFFFFF", colorNeutralStroke2: "#DCE3EA" },
};

export const MAX_THEME_FILES = 50;
export const MAX_THEME_FILE_CHARS = 20_000;

export interface ThemeStore {
  /** The folder the theme files live in. */
  readonly folder: string;
  /** Every valid custom theme, by file name. Built-in themes are not listed. */
  list(): Promise<readonly ThemeFile[]>;
  /** Make sure the folder exists, so it can be opened. */
  ensureFolder(): Promise<void>;
}

export function createThemeStore(fs: FileSystemPort, dataDir: string): ThemeStore {
  const folder = `${dataDir.replace(/[\\/]+$/, "")}\\config\\themes`;
  return {
    folder,
    async ensureFolder() {
      await fs.makeDir(folder);
      // A commented sample to copy. It is only written when missing, so edits to it are kept. The plain
      // JSON sample of earlier versions is replaced, since nobody has edited it.
      const example = `${folder}\\${EXAMPLE_THEME_FILE}`;
      const existing = (await fs.exists(example)) ? await fs.readText(example).catch(() => null) : null;
      if (existing === null || existing === `${JSON.stringify(EXAMPLE_THEME, null, 2)}\n`) await fs.writeTextSynced(example, themeFileText(EXAMPLE_THEME));
    },
    async list() {
      const entries = await fs.listDir(folder).catch(() => null);
      if (entries === null) return [];
      const found: ThemeFile[] = [];
      for (const entry of entries.slice(0, MAX_THEME_FILES * 2)) {
        if (!entry.isFile || !entry.name.endsWith(".json") || entry.name.toLowerCase() === EXAMPLE_THEME_FILE) continue;
        const text = await fs.readText(`${folder}\\${entry.name}`).catch(() => null);
        if (text === null || text.length > MAX_THEME_FILE_CHARS) continue;
        const checked = parseThemeText(text);
        // A file must be named after its theme, and may not shadow a built-in one.
        if (!checked.ok || entry.name !== `${checked.value.id}.json` || BUILT_IN_THEMES.some((b) => b.id === checked.value.id)) continue;
        if (!found.some((t) => t.id === checked.value.id)) found.push(checked.value);
        if (found.length >= MAX_THEME_FILES) break;
      }
      return found.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    },
  };
}
