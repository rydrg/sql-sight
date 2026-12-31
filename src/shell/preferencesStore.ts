/**
 * preferences.json: theme, editor text size, format indent and the environment new
 * tabs start on, kept with the crash-safe JSON store. A missing or damaged file
 * means the defaults. Of a file with a wrong value, the other values are kept.
 */

import { DEFAULT_PREFERENCES, repairPreferences } from "../core/preferences/preferences";
import type { Preferences } from "../core/preferences/preferences";
import { readJsonWithRecovery, writeJsonAtomic } from "../core/storage/jsonStore";
import type { Validation } from "../core/storage/jsonStore";
import type { FileSystemPort } from "../core/storage/ports";

export const PREFERENCES_FILE = "preferences.json";

interface PreferencesFile extends Preferences {
  readonly schemaVersion: 1;
}

const isObject = (raw: unknown): raw is Record<string, unknown> => typeof raw === "object" && raw !== null && !Array.isArray(raw);
function validateFile(raw: unknown): Validation<PreferencesFile> {
  if (!isObject(raw) || raw["schemaVersion"] !== 1) return { ok: false, message: "The preferences version is not supported." };
  return { ok: true, value: { schemaVersion: 1, ...repairPreferences(raw).preferences } };
}
/** editorFontSize becomes "editor font size". */
const inWords = (key: string): string => key.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
const KEEP_BACKUPS = 2;
const options = { supportedVersion: 1, validate: validateFile, keepBackups: KEEP_BACKUPS } as const;

export interface PreferencesStore {
  load(): Promise<Preferences>;
  /** Resolves false when the preferences could not be written. */
  save(preferences: Preferences): Promise<boolean>;
}

/** `onNote` gets a text for the person when the file was damaged. It is said once: the corrected file is saved. */
export function createPreferencesStore(fs: FileSystemPort, dataDir: string, onNote: (text: string) => void = () => undefined): PreferencesStore {
  const path = `${dataDir.replace(/[\\/]+$/, "")}\\${PREFERENCES_FILE}`;
  const save = async (preferences: Preferences): Promise<boolean> => (await writeJsonAtomic(fs, path, { schemaVersion: 1, ...preferences }, options)).ok;
  return {
    save,
    async load() {
      let ignored: readonly string[] = [];
      const r = await readJsonWithRecovery(fs, path, {
        ...options,
        validate: (raw) => {
          const checked = validateFile(raw);
          ignored = checked.ok && isObject(raw) ? repairPreferences(raw).ignored : [];
          return checked;
        },
      });
      if (!r.ok) {
        if (r.error.kind === "unsupported_version") onNote("The settings are from a newer version of SQL Sight. SQL Sight uses the default settings and does not change the file.");
        else if (r.error.kind === "corrupt") {
          onNote("SQL Sight could not read the settings file. It uses the default settings.");
          await save(DEFAULT_PREFERENCES);
        }
        return DEFAULT_PREFERENCES;
      }
      const preferences = repairPreferences({ ...r.value.value }).preferences;
      if (r.value.recoveredFrom !== null) onNote("SQL Sight could not read the settings file. It uses the last backup.");
      else if (ignored.length > 0) onNote(`Some settings were not correct. SQL Sight uses the default for: ${ignored.map(inWords).join(", ")}.`);
      if (r.value.recoveredFrom !== null || ignored.length > 0) await save(preferences);
      return preferences;
    },
  };
}
