/**
 * history-settings.json: the History on/off switch and its limits, kept with the
 * crash-safe JSON store. A missing or damaged file means the defaults.
 */

import { DEFAULT_HISTORY_SETTINGS, HISTORY_SETTINGS_SCHEMA_VERSION, validateStoredSettings } from "../core/history/history";
import type { HistorySettings } from "../core/history/history";
import { readJsonWithRecovery, writeJsonAtomic } from "../core/storage/jsonStore";
import type { FileSystemPort } from "../core/storage/ports";

export const HISTORY_SETTINGS_FILE = "history-settings.json";
const options = { supportedVersion: HISTORY_SETTINGS_SCHEMA_VERSION, validate: validateStoredSettings, keepBackups: 3 } as const;

export interface HistorySettingsStore {
  /** The saved settings, or the defaults when there are none or the file cannot be read. */
  load(): Promise<HistorySettings>;
  /** Resolves false when the settings could not be written. */
  save(settings: HistorySettings): Promise<boolean>;
}

export function createHistorySettingsStore(fs: FileSystemPort, dataDir: string): HistorySettingsStore {
  const path = `${dataDir.replace(/[\\/]+$/, "")}\\${HISTORY_SETTINGS_FILE}`;
  return {
    async load() {
      const r = await readJsonWithRecovery(fs, path, options);
      if (!r.ok) return DEFAULT_HISTORY_SETTINGS;
      const { enabled, maxEntries, retentionDays } = r.value.value;
      return { enabled, maxEntries, retentionDays };
    },
    async save(settings) {
      const r = await writeJsonAtomic(fs, path, { schemaVersion: HISTORY_SETTINGS_SCHEMA_VERSION, ...settings }, options);
      return r.ok;
    },
  };
}
