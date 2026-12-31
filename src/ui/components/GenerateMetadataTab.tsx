import { formatCount } from "../logic/format";
import { useEffect, useState } from "react";
import { APPLICATION_IDS, APPLICATION_NAMES, DEFAULT_APPLICATIONS, parsePrefixes } from "../../core/metadata/names";
import type { ApplicationId, MetadataSettings } from "../../core/metadata/names";
import { applicationRows, cacheText, dateTimeText, prefixDraft } from "../logic/metadata";
import type { MetadataApi } from "../useMetadata";
import { ConfirmDialog } from "./ConfirmDialog";
import { useToast } from "./Toasts";

interface Props {
  readonly metadata: MetadataApi;
  /** The environment whose names are shown and loaded. */
  readonly environmentId: string | null;
}

/** Update Names: for each application, its table prefixes, what is cached and when it was loaded. */
export function GenerateMetadataTab({ metadata, environmentId }: Props) {
  const [drafts, setDrafts] = useState<Readonly<Record<ApplicationId, string>>>(() => toDrafts(metadata.settings));
  const [confirmClear, setConfirmClear] = useState(false);
  const toast = useToast();

  // Show what was loaded from disk once it arrives.
  useEffect(() => {
    setDrafts(toDrafts(metadata.settings));
  }, [metadata.settings]);

  const rows = applicationRows(metadata.settings.applications, metadata.applications);
  const busy = metadata.loading !== null;

  /** Check what is typed. Returns the settings, or shows what is wrong. */
  const readDrafts = (): MetadataSettings | null => {
    const applications = [];
    for (const id of APPLICATION_IDS) {
      const parsed = parsePrefixes(drafts[id]);
      if (!parsed.ok) {
        toast("error", parsed.message);
        return null;
      }
      applications.push({ id, prefixes: parsed.prefixes });
    }
    return { applications };
  };

  const savePrefixes = async (settings: MetadataSettings): Promise<boolean> => {
    const problem = await metadata.saveSettings(settings);
    if (problem !== null) toast("error", problem);
    return problem === null;
  };

  const load = async (id: ApplicationId): Promise<void> => {
    const settings = readDrafts();
    if (settings === null) return;
    // Loading uses the prefixes as typed, so save them first.
    if (!(await savePrefixes(settings))) return;
    const outcome = await metadata.refresh(id);
    if (outcome !== null) toast(outcome.kind, outcome.text);
  };

  /** Load every application in turn, using the prefixes as typed. */
  const syncAll = async (): Promise<void> => {
    const settings = readDrafts();
    if (settings === null || !(await savePrefixes(settings))) return;
    let loaded = 0;
    for (const app of settings.applications) {
      if (app.prefixes.length === 0) continue;
      const outcome = await metadata.refresh(app.id);
      if (outcome === null) return;
      if (outcome.kind !== "ok") {
        toast(outcome.kind, `${APPLICATION_NAMES[app.id]}: ${outcome.text}`);
        return;
      }
      loaded += 1;
    }
    toast("ok", loaded === 0 ? "There are no prefixes. Add a prefix first." : "SQL Sight updated the names of all applications.");
  };

  const save = async (): Promise<void> => {
    const settings = readDrafts();
    if (settings === null) return;
    if (await savePrefixes(settings)) toast("ok", "Prefixes saved.");
  };

  const clear = async (): Promise<void> => {
    setConfirmClear(false);
    const problem = await metadata.clear();
    if (problem !== null) toast("error", problem);
    else toast("ok", "SQL Sight deleted the saved names.");
  };

  return (
    <div className="generate">
      <p className="page-note">
        SQL Sight gets the names of tables, views and columns from your tenant. It keeps the names on this computer. It does not get row data. An update gets the names that start with these prefixes. It can take several minutes. You can continue to work. If you stop it, SQL Sight keeps the names that it has.
      </p>
      {metadata.problem !== null ? <p className="notice notice-error pad" role="alert">{metadata.problem}</p> : null}
      <div className="card">
        <table className="table flush">
          <thead>
            <tr>
              <th>Application</th>
              <th>Table Prefixes</th>
              <th>Names</th>
              <th>Last Updated</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const loadingThis = metadata.loading === row.id;
              return (
                <tr key={row.id}>
                  <td className="strong">{row.name}</td>
                  <td>
                    <textarea
                      className="input prefix-input"
                      rows={2}
                      aria-label={`${row.name} prefixes`}
                      value={drafts[row.id]}
                      onChange={(e) => {
                        setDrafts({ ...drafts, [row.id]: e.target.value });
                      }}
                    />
                  </td>
                  <td>{cacheText(row.info)}</td>
                  <td>{loadingThis ? "Updating…" : dateTimeText(row.info.loadedAt)}</td>
                  <td>
                    {loadingThis ? (
                      <button type="button" className="btn btn-small" onClick={metadata.stop}>
                        Stop
                      </button>
                    ) : (
                      <button type="button" className="btn" disabled={busy || environmentId === null} onClick={() => void load(row.id)}>
                        Update
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="page-actions">
        {busy ? (
          <button type="button" className="btn btn-primary" onClick={metadata.stop}>
            Stop
          </button>
        ) : (
          <button type="button" className="btn btn-primary" disabled={environmentId === null} onClick={() => void syncAll()}>
            Update all
          </button>
        )}
        <button type="button" className="btn" onClick={() => void save()}>
          Save prefixes
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setDrafts(toDrafts({ applications: DEFAULT_APPLICATIONS }));
          }}
        >
          Reset to defaults
        </button>
        <span className="grow" />
        <span className="muted">{formatCount(metadata.columnTables)} tables and views with saved columns</span>
        <button type="button" className="btn btn-outline-danger" disabled={busy || environmentId === null} onClick={() => { setConfirmClear(true); }}>
          Delete names
        </button>
      </div>
      {confirmClear ? (
        <ConfirmDialog
          title="Delete the saved names?"
          message="This deletes the saved names for this environment. You can get them again."
          confirmLabel="Delete names"
          cancelLabel="Keep them"
          onCancel={() => { setConfirmClear(false); }}
          onConfirm={() => void clear()}
        />
      ) : null}
    </div>
  );
}

function toDrafts(settings: MetadataSettings): Readonly<Record<ApplicationId, string>> {
  const drafts = { hcm: "", financials: "", scm: "", common: "" };
  for (const a of settings.applications) drafts[a.id] = prefixDraft(a.prefixes);
  return drafts;
}
