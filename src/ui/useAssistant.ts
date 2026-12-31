import { useCallback, useEffect, useState } from "react";
import { DEFAULT_ASSISTANT_SETTINGS } from "../core/assistant/assistant";
import type { AssistantSettings } from "../core/assistant/assistant";
import { useClient } from "./clientContext";

export interface AssistantApi {
  readonly settings: AssistantSettings;
  /** Save a new choice. Resolves to a problem message, or null when saved. */
  readonly save: (settings: AssistantSettings) => Promise<string | null>;
}

/** Which AI assistant or search engine Ask AI opens. */
export function useAssistant(): AssistantApi {
  const client = useClient();
  const [settings, setSettings] = useState<AssistantSettings>(DEFAULT_ASSISTANT_SETTINGS);

  useEffect(() => {
    void client.getAssistantSettings({}).then((answer) => {
      if (answer.ok) setSettings(answer.value);
    });
  }, [client]);

  const save = useCallback(
    async (next: AssistantSettings): Promise<string | null> => {
      const answer = await client.saveAssistantSettings({ settings: next });
      if (!answer.ok) return answer.error.message;
      setSettings(answer.value);
      return null;
    },
    [client],
  );

  return { settings, save };
}
