import { useCallback, useEffect, useState } from "react";
import { DEFAULT_PREFERENCES } from "../core/preferences/preferences";
import type { Preferences } from "../core/preferences/preferences";
import { useClient } from "./clientContext";

export interface PreferencesApi {
  readonly preferences: Preferences;
  /** True once the saved preferences have been read, so a saved theme is not overwritten by the default. */
  readonly loaded: boolean;
  /** Save new preferences. Resolves to a problem message, or null when saved. */
  readonly save: (preferences: Preferences) => Promise<string | null>;
}

/** Theme, editor text size, format indent and the environment new tabs start on. */
export function usePreferences(): PreferencesApi {
  const client = useClient();
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void client.getPreferences({}).then((answer) => {
      if (answer.ok) setPreferences(answer.value);
      setLoaded(true);
    });
  }, [client]);

  const save = useCallback(
    async (next: Preferences): Promise<string | null> => {
      const answer = await client.savePreferences({ preferences: next });
      if (!answer.ok) return answer.error.message;
      setPreferences(answer.value);
      return null;
    },
    [client],
  );

  return { preferences, loaded, save };
}
