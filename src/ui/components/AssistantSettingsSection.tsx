import { LockIcon } from "./Icons";
import { useEffect, useState } from "react";
import { DEFAULT_ASSISTANT_SETTINGS, MAX_CUSTOM_URL_CHARS, PROVIDERS, validateCustomUrl } from "../../core/assistant/assistant";
import type { ProviderId } from "../../core/assistant/assistant";
import type { AssistantApi } from "../useAssistant";
import { SettingsFooter } from "./SettingsFooter";
import { useToast } from "./Toasts";

const CARD_NOTES: Readonly<Record<ProviderId, string>> = {
  claude: "Anthropic Claude",
  gemini: "Google Gemini",
  copilot: "Copilot web assistant",
  google: "Web search query",
  duckduckgo: "Web search (private)",
  custom: "",
};

/** Choose where the Ask AI button sends your question. */
export function AssistantSettingsSection({ assistant }: { readonly assistant: AssistantApi }) {
  const toast = useToast();
  const [providerId, setProviderId] = useState<ProviderId>(assistant.settings.providerId);
  const [customUrl, setCustomUrl] = useState(assistant.settings.customUrl ?? "");
  const [error, setError] = useState<string | null>(null);

  // Show what was loaded from disk once it arrives.
  useEffect(() => {
    setProviderId(assistant.settings.providerId);
    setCustomUrl(assistant.settings.customUrl ?? "");
  }, [assistant.settings]);

  const save = async (): Promise<void> => {
    let url: string | null = null;
    if (providerId === "custom") {
      const checked = validateCustomUrl(customUrl);
      if (!checked.ok) {
        setError(checked.message);
        return;
      }
      url = checked.value;
    }
    setError(null);
    // A different destination is asked about again the next time.
    const changed = providerId !== assistant.settings.providerId || url !== assistant.settings.customUrl;
    const problem = await assistant.save({ providerId, customUrl: url, acknowledged: changed ? false : assistant.settings.acknowledged });
    if (problem !== null) toast("error", problem);
    else toast("ok", "Settings saved.");
  };

  return (
    <section className="settings-page" aria-labelledby="assistant-heading">
      <div className="settings-scroll">
        <h1 id="assistant-heading">Ask AI</h1>
        <p className="muted">
          The Ask AI button opens this assistant in your browser and adds your question. SQL Sight does not store AI keys.
        </p>
        <div className="card">
          <h2>Choose an Assistant</h2>
          <div className="provider-grid" role="radiogroup" aria-label="Assistant or search engine">
            {PROVIDERS.map((p) => (
              <label key={p.id} className={`provider-card${providerId === p.id ? " selected" : ""}`}>
                <input
                  type="radio"
                  name="assistant-provider"
                  checked={providerId === p.id}
                  onChange={() => {
                    setProviderId(p.id);
                    setError(null);
                  }}
                />
                <span className="provider-text">
                  <span className="strong">
                    {p.id === "custom" ? "Other (custom URL)" : p.name}
                    {p.id === "claude" ? " (default)" : ""}
                  </span>
                  {p.id === "custom" ? (
                    <input
                      className="input"
                      aria-label="Web address with {q} where the question goes"
                      value={customUrl}
                      maxLength={MAX_CUSTOM_URL_CHARS}
                      placeholder="https://example.com/?q={q}"
                      aria-invalid={error !== null}
                      aria-describedby={error !== null ? "assistant-url-error" : undefined}
                      onFocus={() => { setProviderId("custom"); }}
                      onChange={(e) => { setCustomUrl(e.target.value); }}
                    />
                  ) : (
                    <span className="muted small">{p.template === null ? `${CARD_NOTES[p.id]} (you paste the question)` : CARD_NOTES[p.id]}</span>
                  )}
                </span>
              </label>
            ))}
          </div>
          {error !== null ? <p id="assistant-url-error" className="field-error" role="alert">{error}</p> : null}
        </div>
        <div className="card">
          <h2>What Is Sent</h2>
          <p>Your query, the code of the last error, and the column names of the tables in your query. You see the question before it is sent, and you can change it. Note that if the question is too long, SQL Sight copies it onto the clipboard. In such cases, please paste it into the assistant.</p>
          <h3>Never Sent</h3>
          <ul className="never-sent">
            <li><LockIcon />Row results or query data</li>
            <li><LockIcon />Passwords, tenant addresses, user names and environment names</li>
          </ul>
          <p className="muted">The question goes into the web address and the browser history. Remove real names and numbers from your query first.</p>
        </div>
      </div>
      <SettingsFooter
        onSave={() => void save()}
        onReset={() => {
          setProviderId(DEFAULT_ASSISTANT_SETTINGS.providerId);
          setCustomUrl("");
          setError(null);
        }}
      />
    </section>
  );
}
