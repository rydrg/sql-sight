/**
 * Custom themes: one JSON file per theme in <data>\config\themes. People add and edit the
 * files by hand; the app reads them, and deletes one when asked. A file that is not valid is
 * left out, with the reason.
 * The app also keeps an example to copy and a schema for code editors in the folder.
 */

import { builtInTheme } from "../core/themes/theme";
import { SCHEMA_FILE, exampleThemeText, parseThemeText, themeSchemaText } from "../core/themes/themeFile";
import type { Theme } from "../core/themes/theme";
import type { FileSystemPort } from "../core/storage/ports";

/** The sample theme left in the folder. It is a template to copy: it is never listed or used. */
export const EXAMPLE_THEME_FILE = "example.json";
export const MAX_THEME_FILES = 50;
export const MAX_THEME_FILE_CHARS = 20_000;

/** A file in the themes folder that is not used, and why. */
export interface RejectedTheme {
  readonly file: string;
  readonly reason: string;
}

export interface ThemeList {
  readonly themes: readonly Theme[];
  readonly rejected: readonly RejectedTheme[];
}

export interface ThemeStore {
  /** The folder the theme files live in. */
  readonly folder: string;
  /** Every usable custom theme, by name, and the files left out. Built-in themes are not listed. */
  list(): Promise<ThemeList>;
  /** Delete the file of a listed custom theme. False when there is no such theme. */
  remove(id: string): Promise<boolean>;
  /** Make sure the folder exists, with the example and the schema in it. */
  ensureFolder(): Promise<void>;
}

const byName = (a: string, b: string): number => a.localeCompare(b, "en");

export function createThemeStore(fs: FileSystemPort, dataDir: string): ThemeStore {
  const folder = `${dataDir.replace(/[\\/]+$/, "")}\\config\\themes`;
  const read = async (path: string): Promise<string | null> => fs.readText(path).catch(() => null);
  async function list(): Promise<ThemeList> {
    const entries = (await fs.listDir(folder).catch(() => null)) ?? [];
    const files = entries
      .filter((e) => e.isFile && e.name.toLowerCase().endsWith(".json") && ![EXAMPLE_THEME_FILE, SCHEMA_FILE].includes(e.name.toLowerCase()))
      .map((e) => e.name)
      .sort(byName);
    const themes: Theme[] = [];
    const rejected: RejectedTheme[] = [];
    for (const file of files) {
      const leftOut = (reason: string): void => {
        if (rejected.length < MAX_THEME_FILES) rejected.push({ file, reason });
      };
      if (themes.length >= MAX_THEME_FILES) {
        leftOut(`Only ${String(MAX_THEME_FILES)} custom themes are listed.`);
        continue;
      }
      const text = await read(`${folder}\\${file}`);
      if (text === null) leftOut("The file could not be read.");
      else if (text.length > MAX_THEME_FILE_CHARS) leftOut("The file is too large.");
      else {
        const checked = parseThemeText(text);
        if (!checked.ok) leftOut(checked.message);
        else if (builtInTheme(checked.value.id) !== undefined) leftOut(`"id" ${checked.value.id} belongs to a built-in theme. Choose another.`);
        else if (file !== `${checked.value.id}.json`) leftOut(`The file must be named ${checked.value.id}.json, like its "id".`);
        else themes.push(checked.value);
      }
    }
    return { themes: themes.sort((a, b) => byName(a.name, b.name)), rejected };
  }

  return {
    folder,
    async ensureFolder() {
      await fs.makeDir(folder);
      // The example is only written when missing, so edits to it are kept. The schema belongs to the app.
      const example = `${folder}\\${EXAMPLE_THEME_FILE}`;
      if (!(await fs.exists(example))) await fs.writeTextSynced(example, exampleThemeText());
      const schema = `${folder}\\${SCHEMA_FILE}`;
      const wanted = themeSchemaText();
      if ((await read(schema)) !== wanted) await fs.writeTextSynced(schema, wanted);
    },
    list,
    async remove(id) {
      // Only what the list accepts is deleted, under the same rules: the ID, the exact file name and the size.
      // Never the example, the schema or a file that is left out. A listed ID is safe to put in a path.
      if (!(await list()).themes.some((t) => t.id === id)) return false;
      await fs.remove(`${folder}\\${id}.json`);
      return true;
    },
  };
}
