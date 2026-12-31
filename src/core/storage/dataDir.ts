/**
 * Chooses the folder where the app keeps its files (settings, sessions, history).
 * Pure logic: the caller supplies the command line, environment and a folder check.
 */

import { normalizeWindowsPath } from "../path/windowsPath";

/** Where the app keeps its data, and which rule chose it. */
export type DataDirSource = "flag" | "env" | "portable" | "default";

export type DataDirResult =
  | { readonly ok: true; readonly path: string; readonly source: DataDirSource }
  | { readonly ok: false; readonly source: DataDirSource | "startup"; readonly message: string };

export interface DataDirInputs {
  /** Command-line arguments after the executable name. */
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Folder that contains the executable. */
  readonly exeDir: string;
  /** Value of %LOCALAPPDATA%. The roaming %APPDATA% folder is never used. */
  readonly localAppData: string | undefined;
  /** Port: does this folder exist? */
  readonly directoryExists: (path: string) => Promise<boolean>;
}

export const DATA_DIR_FLAG = "--data-dir";
export const DATA_DIR_ENV = "SQLSIGHT_DATA_DIR";
export const PORTABLE_FOLDER = "data";
export const DEFAULT_FOLDER = "SQLSight";
/** Inside the data folder: the caches of the browser engine. */
export const BROWSER_FOLDER = "browser";

type FlagParse =
  | { readonly kind: "absent" }
  | { readonly kind: "value"; readonly value: string }
  | { readonly kind: "error"; readonly message: string };

function parseFlag(argv: readonly string[]): FlagParse {
  let value: string | undefined;
  let count = 0;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) continue;
    if (arg === "--") break;
    if (arg === DATA_DIR_FLAG) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) {
        return { kind: "error", message: `${DATA_DIR_FLAG} needs a folder path.` };
      }
      value = next;
      count += 1;
      i += 1;
    } else if (arg.startsWith(`${DATA_DIR_FLAG}=`)) {
      value = arg.slice(DATA_DIR_FLAG.length + 1);
      count += 1;
    }
  }
  if (count === 0) return { kind: "absent" };
  if (count > 1) return { kind: "error", message: `${DATA_DIR_FLAG} was given more than once.` };
  if (value === undefined || value.trim() === "") return { kind: "error", message: `${DATA_DIR_FLAG} needs a folder path.` };
  return { kind: "value", value };
}

function check(source: DataDirSource, raw: string, label: string): DataDirResult {
  const n = normalizeWindowsPath(raw);
  if (!n.ok) return { ok: false, source, message: `${label} is not a usable folder path: ${n.message}` };
  if (n.isUnc) {
    return { ok: false, source, message: `${label} points to a network folder. Use a local folder; app data does not work reliably on network shares.` };
  }
  return { ok: true, path: n.path, source };
}

/**
 * Decide where app data lives. Order: `--data-dir` flag, `SQLSIGHT_DATA_DIR`,
 * portable mode (a `data` folder beside the exe), then `%LOCALAPPDATA%\SQLSight`.
 *
 * A source that is present but invalid is an error. It never falls through to a
 * lower-priority source, so a typo cannot silently move the data. The roaming
 * APPDATA folder is never used.
 */
export async function resolveDataDir(inputs: DataDirInputs): Promise<DataDirResult> {
  const flag = parseFlag(inputs.argv);
  if (flag.kind === "error") return { ok: false, source: "flag", message: flag.message };
  if (flag.kind === "value") return check("flag", flag.value, `The ${DATA_DIR_FLAG} value`);

  const fromEnv = inputs.env[DATA_DIR_ENV];
  if (fromEnv !== undefined && fromEnv.trim() !== "") {
    return check("env", fromEnv, `The ${DATA_DIR_ENV} variable`);
  }

  const exe = normalizeWindowsPath(inputs.exeDir);
  if (exe.ok && !exe.isUnc) {
    const portable = exe.path.endsWith("\\") ? `${exe.path}${PORTABLE_FOLDER}` : `${exe.path}\\${PORTABLE_FOLDER}`;
    if (await inputs.directoryExists(portable)) {
      return check("portable", portable, "The portable data folder");
    }
  }

  const local = inputs.localAppData;
  if (local === undefined || local.trim() === "") {
    return { ok: false, source: "default", message: "The LOCALAPPDATA folder is not available, so the default data folder cannot be chosen. Set SQLSIGHT_DATA_DIR or pass --data-dir." };
  }
  const base = normalizeWindowsPath(local);
  if (!base.ok || base.isUnc) {
    return { ok: false, source: "default", message: "The LOCALAPPDATA folder is not a usable local path." };
  }
  return check("default", base.path.endsWith("\\") ? `${base.path}${DEFAULT_FOLDER}` : `${base.path}\\${DEFAULT_FOLDER}`, "The default data folder");
}
