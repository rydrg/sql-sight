/**
 * assistant-settings.json: which AI assistant or search engine "Ask AI" opens,
 * and whether the person has seen what it sends. Kept with the crash-safe JSON
 * store. A missing or damaged file means the defaults (Claude, not yet agreed).
 */

import { DEFAULT_ASSISTANT_SETTINGS, validateAssistantSettings } from "../core/assistant/assistant";
import type { AssistantSettings } from "../core/assistant/assistant";
import { readJsonWithRecovery, writeJsonAtomic } from "../core/storage/jsonStore";
import type { Validation } from "../core/storage/jsonStore";
import type { FileSystemPort } from "../core/storage/ports";

export const ASSISTANT_SETTINGS_FILE = "assistant-settings.json";

interface SettingsFile extends AssistantSettings {
  readonly schemaVersion: 1;
}

function validateFile(raw: unknown): Validation<SettingsFile> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw) || (raw as Record<string, unknown>)["schemaVersion"] !== 1) {
    return { ok: false, message: "The Ask AI settings version is not supported." };
  }
  const checked = validateAssistantSettings(Object.fromEntries(Object.entries(raw).filter(([key]) => key !== "schemaVersion")));
  return checked.ok ? { ok: true, value: { schemaVersion: 1, ...checked.value } } : checked;
}
const options = { supportedVersion: 1, validate: validateFile, keepBackups: 2 } as const;

export interface AssistantStore {
  load(): Promise<AssistantSettings>;
  /** Resolves false when the settings could not be written. */
  save(settings: AssistantSettings): Promise<boolean>;
}

export function createAssistantStore(fs: FileSystemPort, dataDir: string): AssistantStore {
  const path = `${dataDir.replace(/[\\/]+$/, "")}\\${ASSISTANT_SETTINGS_FILE}`;
  return {
    async load() {
      const r = await readJsonWithRecovery(fs, path, options);
      if (!r.ok) return DEFAULT_ASSISTANT_SETTINGS;
      const { providerId, customUrl, acknowledged } = r.value.value;
      return { providerId, customUrl, acknowledged };
    },
    async save(settings) {
      return (await writeJsonAtomic(fs, path, { schemaVersion: 1, ...settings }, options)).ok;
    },
  };
}
