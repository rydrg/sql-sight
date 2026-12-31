import { useCallback, useEffect, useState } from "react";
import { DEFAULT_HISTORY_SETTINGS } from "../../core/history/history";
import { useClient } from "../clientContext";
import { formFromSettings, settingsFromForm } from "../logic/history";
import type { HistoryForm } from "../logic/history";
import { ConfirmDialog } from "./ConfirmDialog";
import { useToast } from "./Toasts";

type Errors = { maxEntries?: string; retentionDays?: string };

export interface HistoryFormApi {
  readonly form: HistoryForm | null;
  readonly errors: Errors;
  readonly setForm: (form: HistoryForm) => void;
  /** Save the form. Resolves true when it was saved (or there was nothing to save), false when a field is wrong or the save failed. */
  readonly save: () => Promise<boolean>;
  readonly reset: () => void;
}

/** The history settings as a form, loaded from and saved to the shell. */
export function useHistoryForm(): HistoryFormApi {
  const client = useClient();
  const toast = useToast();
  const [form, setForm] = useState<HistoryForm | null>(null);
  const [errors, setErrors] = useState<Errors>({});

  useEffect(() => {
    void client.getHistorySettings({}).then((answer) => {
      if (answer.ok) setForm(formFromSettings(answer.value));
      else toast("error", answer.error.message);
    });
  }, [client, toast]);

  const save = useCallback(async (): Promise<boolean> => {
    if (form === null) return true;
    const parsed = settingsFromForm(form);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      document.getElementById(parsed.errors.maxEntries !== undefined ? "history-max" : "history-days")?.focus();
      return false;
    }
    setErrors({});
    const answer = await client.saveHistorySettings({ settings: parsed.settings });
    if (!answer.ok) {
      toast("error", answer.error.message);
      return false;
    }
    setForm(formFromSettings(answer.value));
    return true;
  }, [client, form, toast]);

  const reset = useCallback(() => {
    setForm(formFromSettings(DEFAULT_HISTORY_SETTINGS));
    setErrors({});
  }, []);

  return { form, errors, setForm, save, reset };
}

/** Query history: on/off, how many queries to keep and for how long, and clearing it. Shown inside General settings. */
export function HistoryCard({ api }: { readonly api: HistoryFormApi }) {
  const client = useClient();
  const toast = useToast();
  const [confirmClear, setConfirmClear] = useState(false);
  const { form, errors, setForm } = api;

  const clearAll = async (): Promise<void> => {
    setConfirmClear(false);
    const answer = await client.clearHistory({});
    if (answer.ok) toast("ok", "SQL Sight deleted the history.");
    else toast("error", answer.error.message);
  };

  if (form === null) return null;
  return (
    <div className="card">
      <h2>Query History</h2>
      <p className="muted">Saves the queries that you run in each tab. SQL Sight deletes them when you close the tab. It does not save the results.</p>
      <label className="check strong">
        <input type="checkbox" checked={form.enabled} onChange={(e) => { setForm({ ...form, enabled: e.target.checked }); }} /> Save query history
      </label>
      <fieldset className="plain-fieldset" disabled={!form.enabled}>
        <div className="aligned-fields">
          <label htmlFor="history-max">Largest number of queries:</label>
          <input id="history-max" className="input" inputMode="numeric" value={form.maxEntries} aria-invalid={errors.maxEntries !== undefined} aria-describedby={errors.maxEntries !== undefined ? "history-max-error" : undefined} onChange={(e) => { setForm({ ...form, maxEntries: e.target.value }); }} />
          <span />
          {errors.maxEntries !== undefined ? <p id="history-max-error" className="field-error full-row">{errors.maxEntries}</p> : null}
          <label htmlFor="history-days">Delete queries older than:</label>
          <input id="history-days" className="input" inputMode="numeric" placeholder="No limit" value={form.retentionDays} aria-invalid={errors.retentionDays !== undefined} aria-describedby={errors.retentionDays !== undefined ? "history-days-error" : undefined} onChange={(e) => { setForm({ ...form, retentionDays: e.target.value }); }} />
          <span>days</span>
          {errors.retentionDays !== undefined ? <p id="history-days-error" className="field-error full-row">{errors.retentionDays}</p> : null}
        </div>
      </fieldset>
      <p className="muted">If you turn history off, SQL Sight keeps the old queries but saves no new ones.</p>
      <button type="button" className="btn btn-outline-danger" onClick={() => { setConfirmClear(true); }}>
        Delete all history
      </button>
      {confirmClear ? (
        <ConfirmDialog
          title="Delete all history?"
          message="This deletes the saved queries of all tabs. You cannot undo this."
          confirmLabel="Delete all history"
          cancelLabel="Keep it"
          onCancel={() => { setConfirmClear(false); }}
          onConfirm={() => void clearAll()}
        />
      ) : null}
    </div>
  );
}
