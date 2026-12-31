import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { DEFAULT_PREFERENCES } from "../../core/preferences/preferences";
import type { StoragePaths, StorageTarget } from "../../core/ipc/contracts";
import { useClient } from "../clientContext";
import type { PreferencesApi } from "../usePreferences";
import { Resizer } from "./Resizer";
import { SettingsFooter } from "./SettingsFooter";
import { useToast } from "./Toasts";

interface StorageRow {
  readonly label: string;
  readonly key: keyof StoragePaths;
  /** The folder that Open shows, or null for a file. */
  readonly target: StorageTarget | null;
  readonly note: string;
}

const DATA_ROW: StorageRow = { label: "Data Folder", key: "data", target: "data", note: "Settings, environments and the session. The items below are in this folder." };
const ROWS: readonly StorageRow[] = [
  { label: "Unsaved Text (Autosave)", key: "autosave", target: "autosave", note: "SQL Sight keeps unsaved text in this folder. Files that you save stay where they are." },
  { label: "Table Names", key: "metadata", target: "metadata", note: "Table and column names from the tenant. You can delete them and get them again." },
  { label: "History Database", key: "history", target: null, note: "Past queries, per tab." },
  { label: "Diagnostic Logs", key: "logs", target: "logs", note: "diagnostics.log. SQL Sight writes it only when the diagnostic log is on." },
  { label: "Themes", key: "themes", target: "themes", note: "Put theme files here." },
];

const PATH_WIDTH = { min: 200, max: 640 } as const;
/** The labels, the Open buttons and the space between them. The same numbers are in styles.css (.storage). */
const BESIDE_PATHS = 278;

/** Where the files are kept, and the diagnostic log. */
export function DataSettingsSection({ prefs }: { readonly prefs: PreferencesApi }) {
  const toast = useToast();
  const client = useClient();
  const [diagnostics, setDiagnostics] = useState(prefs.preferences.diagnosticsEnabled);
  const [paths, setPaths] = useState<StoragePaths | null>(null);
  // All path boxes have one width. Null: as wide as there is space.
  const [width, setWidth] = useState<number | null>(null);
  const [space, setSpace] = useState<number>(PATH_WIDTH.max);
  const storage = useRef<HTMLDivElement>(null);

  // Show what was loaded from disk once it arrives.
  useEffect(() => {
    setDiagnostics(prefs.preferences.diagnosticsEnabled);
  }, [prefs.preferences]);
  useEffect(() => {
    void client.getStoragePaths({}).then((answer) => {
      if (answer.ok) setPaths(answer.value);
    });
  }, [client]);
  useLayoutEffect(() => {
    const box = storage.current;
    if (box === null) return;
    const measure = (): void => {
      setSpace(Math.max(PATH_WIDTH.min, Math.min(PATH_WIDTH.max, box.clientWidth - BESIDE_PATHS)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => {
      observer.disconnect();
    };
  }, []);

  const save = async (): Promise<void> => {
    const problem = await prefs.save({ ...prefs.preferences, diagnosticsEnabled: diagnostics });
    if (problem !== null) toast("error", problem);
    else toast("ok", "Data and diagnostics settings saved.");
  };
  const open = async (target: StorageTarget): Promise<void> => {
    const answer = await client.openStorageFolder({ target });
    if (!answer.ok) toast("error", answer.error.message);
  };
  const row = ({ label, key, target, note }: StorageRow) => (
    <div key={key} className="storage-row">
      <dt>{label}</dt>
      <dd>
        <code className="path-box">{paths?.[key] ?? "…"}</code>
        <span className="muted small">{note}</span>
      </dd>
      {target !== null ? (
        <dd className="storage-actions">
          <button type="button" className="btn btn-small" aria-label={`Open: ${label}`} disabled={paths === null} onClick={() => void open(target)}>
            Open
          </button>
        </dd>
      ) : null}
    </div>
  );

  return (
    <section className="settings-page" aria-labelledby="data-heading">
      <div className="settings-scroll">
        <h1 id="data-heading">Data and Diagnostics</h1>
        <p className="muted">Where SQL Sight keeps its files, and the log that helps to find problems.</p>
        <div className="card">
          <h2>Data and Storage</h2>
          <p className="muted">
            SQL Sight saves your text automatically while you type. It changes a file only when you select Save. To keep all the data beside the program (portable mode), put a folder named <code>data</code> next to SQLSight.exe.
          </p>
          <div className="storage" ref={storage} style={width === null ? undefined : ({ "--path-width": `${String(width)}px` } as CSSProperties)}>
            <dl className="storage-list">{row(DATA_ROW)}</dl>
            <hr />
            <dl className="storage-list">{ROWS.map(row)}</dl>
            <Resizer orientation="vertical" label="Change the width of the paths" value={Math.min(space, width ?? space)} min={PATH_WIDTH.min} max={space} onChange={setWidth} onCommit={setWidth} />
          </div>
        </div>
        <div className="card">
          <h2>Diagnostics</h2>
          <p className="muted">
            Saves a log that helps to find connection problems. The log contains start times, sign-in steps, requests to BI Publisher (address, status, size and time), error codes, update checks and exports (type, size and number of rows). It does not contain passwords, queries, error texts or results. The log stays on this computer.
          </p>
          <label className="check">
            <input type="checkbox" checked={diagnostics} onChange={(e) => { setDiagnostics(e.target.checked); }} /> Save the diagnostic log
          </label>
        </div>
      </div>
      <SettingsFooter
        onSave={() => void save()}
        onReset={() => {
          setDiagnostics(DEFAULT_PREFERENCES.diagnosticsEnabled);
        }}
      />
    </section>
  );
}
