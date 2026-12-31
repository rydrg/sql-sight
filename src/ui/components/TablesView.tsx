import { moveInList, moveInTabs } from "../listFocus";
import { EmptyIcon } from "./Icons";
import { useMemo, useState } from "react";
import { APPLICATION_NAMES, hasPrefix, rankSuggestions } from "../../core/metadata/names";
import type { ApplicationId } from "../../core/metadata/names";
import type { EnvironmentSummary } from "../../core/ipc/contracts";
import { environmentOptionLabel } from "../logic/environmentForm";
import { moduleOf, selectColumns } from "../logic/metadata";
import type { MetadataApi } from "../useMetadata";
import { useColumnDetails } from "../useColumnDetails";
import { GenerateMetadataTab } from "./GenerateMetadataTab";
import { useToast } from "./Toasts";

interface Props {
  readonly metadata: MetadataApi;
  readonly environments: readonly EnvironmentSummary[];
  readonly environmentId: string | null;
  readonly onEnvironment: (id: string | null) => void;
  /** Spaces per indent level, for the copied SELECT. */
  readonly indent: number;
  /** Open SELECT * from the table in a new tab and run it. */
  readonly onPreview: (table: string) => void;
  /** Go to Settings > Environments. */
  readonly onOpenEnvironments: () => void;
}

const SHOWN = 300;
type Kind = "all" | "tables" | "views";

/** Tables and Views: browse the names loaded from the tenant and look at a table's columns, or load the names. */
export function TablesView({ metadata, environments, environmentId, onEnvironment, indent, onPreview, onOpenEnvironments }: Props) {
  const [tab, setTab] = useState<"browse" | "generate">("browse");

  return (
    <section className="tables-view" aria-label="Tables and Views">
      <header className="page-head">
        <h1>Tables and Views</h1>
        <div className="page-head-actions">
          <label className="field">
            <span className="muted">Environment</span>
            <select className="select" value={environmentId ?? ""} onChange={(e) => { onEnvironment(e.target.value === "" ? null : e.target.value); }}>
              {environments.length === 0 ? <option value="">No environments yet</option> : null}
              {environments.map((env) => (
                <option key={env.id} value={env.id}>
                  {environmentOptionLabel(env)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>
      <div className="subtabs" role="tablist" aria-label="Tables and Views" onKeyDown={moveInTabs}>
        <button type="button" role="tab" tabIndex={tab === "browse" ? 0 : -1} aria-selected={tab === "browse"} className={`subtab${tab === "browse" ? " active" : ""}`} onClick={() => { setTab("browse"); }}>
          Browse
        </button>
        <button type="button" role="tab" tabIndex={tab === "generate" ? 0 : -1} aria-selected={tab === "generate"} className={`subtab${tab === "generate" ? " active" : ""}`} onClick={() => { setTab("generate"); }}>
          Update Names
        </button>
      </div>
      {tab === "browse" ? (
        <BrowseObjects metadata={metadata} environmentId={environmentId} environmentCount={environments.length} onOpenEnvironments={onOpenEnvironments} indent={indent} onPreview={onPreview} onGenerate={() => { setTab("generate"); }} />
      ) : (
        <GenerateMetadataTab metadata={metadata} environmentId={environmentId} />
      )}
    </section>
  );
}

function BrowseObjects({ metadata, environmentId, environmentCount, onOpenEnvironments, indent, onPreview, onGenerate }: { readonly metadata: MetadataApi; readonly environmentId: string | null; readonly environmentCount: number; readonly onOpenEnvironments: () => void; readonly indent: number; readonly onPreview: (table: string) => void; readonly onGenerate: () => void }) {
  const [text, setText] = useState("");
  const [only, setOnly] = useState<ApplicationId | "all">("all");
  const [kind, setKind] = useState<Kind>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [columnFilter, setColumnFilter] = useState("");
  const toast = useToast();
  const { tables, views, settings } = metadata;
  const viewSet = useMemo(() => new Set(views), [views]);
  const prefixGroups = useMemo(() => settings.applications.map((a) => a.prefixes), [settings]);

  const pool = useMemo(() => {
    let list: readonly string[] = tables;
    if (only !== "all") {
      const prefixes = settings.applications.find((a) => a.id === only)?.prefixes ?? [];
      list = list.filter((t) => hasPrefix(t, prefixes));
    }
    if (kind === "views") list = list.filter((t) => viewSet.has(t));
    if (kind === "tables") list = list.filter((t) => !viewSet.has(t));
    return list;
  }, [tables, only, kind, settings, viewSet]);
  const shown = useMemo(() => {
    const typed = text.trim();
    return typed === "" ? pool.slice(0, SHOWN) : rankSuggestions(typed, pool, prefixGroups, SHOWN);
  }, [pool, text, prefixGroups]);

  const details = useColumnDetails(environmentId, selected);

  if (environmentId === null) {
    return (
      <div className="empty-state">
        <EmptyIcon kind="table" />
        <p>{environmentCount === 0 ? "No environments yet. Add one to browse its tables and views." : "Choose an environment to browse its tables and views."}</p>
        {environmentCount === 0 ? (
          <button type="button" className="btn btn-primary" onClick={onOpenEnvironments}>
            Go to environments
          </button>
        ) : null}
      </div>
    );
  }
  if (tables.length === 0 && metadata.loading === null) {
    return (
      <div className="page-note">
        <p>No table or view names are saved for this environment yet.</p>
        <button type="button" className="btn btn-primary" onClick={onGenerate}>
          Go to Update Names
        </button>
      </div>
    );
  }

  const columns = details.status === "ready" ? details.columns : [];
  const filteredColumns = columnFilter.trim() === "" ? columns : columns.filter((c) => c.name.includes(columnFilter.trim().toUpperCase()));
  const selectedKind = selected === null ? null : details.status === "ready" && details.kind !== null ? details.kind : viewSet.has(selected) ? "VIEW" : "TABLE";
  const moduleId = selected === null ? null : moduleOf(selected, settings.applications);

  const copySelect = (): void => {
    if (selected === null) return;
    const sql = selectColumns(selected, columns.map((c) => c.name), indent);
    navigator.clipboard.writeText(sql).then(
      () => { toast("ok", "The SELECT was copied."); },
      () => { toast("error", "The SELECT could not be copied."); },
    );
  };

  return (
    <div className="browse">
      <div className="filter-strip">
        <input type="search" className="input grow" placeholder="Search tables and views" aria-label="Search tables and views" value={text} onChange={(e) => { setText(e.target.value); }} />
        <select className="select" aria-label="Application" value={only} onChange={(e) => { setOnly(e.target.value as ApplicationId | "all"); }}>
          <option value="all">All applications</option>
          {settings.applications.map((a) => (
            <option key={a.id} value={a.id}>
              {APPLICATION_NAMES[a.id]}
            </option>
          ))}
        </select>
        <div className="segmented" role="group" aria-label="Show">
          {(["all", "tables", "views"] as const).map((k) => (
            <button key={k} type="button" className={`segment${kind === k ? " active" : ""}`} aria-pressed={kind === k} onClick={() => { setKind(k); }}>
              {k === "all" ? "All" : k === "tables" ? "Tables" : "Views"}
            </button>
          ))}
        </div>
      </div>
      <div className="split">
        <div className="object-list" role="listbox" aria-label="Tables and Views" onKeyDown={moveInList}>
          {shown.length === 0 ? <p className="muted pad">{kind === "views" && views.length === 0 ? "There are no views yet. Get them with Update Names." : "Nothing matches."}</p> : null}
          {shown.map((name) => (
            <button key={name} type="button" role="option" data-item tabIndex={name === (selected !== null && shown.includes(selected) ? selected : shown[0]) ? 0 : -1} aria-selected={selected === name} className={`object-item${selected === name ? " active" : ""}`} onClick={() => { setSelected(name); setColumnFilter(""); }}>
              <span className="object-name">{name}</span>
              <span className="badge badge-kind">{viewSet.has(name) ? "VIEW" : "TABLE"}</span>
            </button>
          ))}
          {pool.length > shown.length ? <p className="muted pad small">First {String(SHOWN)} shown. Type to narrow.</p> : null}
        </div>
        <div className="object-detail">
          {selected === null ? (
            <p className="muted pad">Choose a table or view to see its columns.</p>
          ) : (
            <>
              <div className="detail-head">
                <h2>{selected}</h2>
                <span className="badge badge-kind">{selectedKind}</span>
                {moduleId !== null ? <span className="badge badge-module">{APPLICATION_NAMES[moduleId]}</span> : null}
                <span className="grow" />
                <button type="button" className="btn" onClick={() => { onPreview(selected); }}>
                  Preview data
                </button>
                <button type="button" className="btn" disabled={details.status !== "ready" || columns.length === 0} onClick={copySelect}>
                  Copy SELECT
                </button>
              </div>
              <div className="detail-filter">
                <input type="search" className="input" placeholder="Filter columns..." aria-label="Filter columns" value={columnFilter} onChange={(e) => { setColumnFilter(e.target.value); }} />
                <span className="muted">{details.status === "ready" ? `${String(columns.length)} ${columns.length === 1 ? "column" : "columns"}${moduleId === null ? "" : ` • ${APPLICATION_NAMES[moduleId]}`}` : ""}</span>
              </div>
              {details.status === "loading" ? <p className="muted pad">Reading the columns from the tenant…</p> : null}
              {details.status === "error" ? <p className="notice notice-error pad" role="alert">{details.message}</p> : null}
              {details.status === "ready" && columns.length === 0 ? <p className="muted pad">No columns were found. The name may not be readable by this account.</p> : null}
              {details.status === "ready" && columns.length > 0 ? (
                <div className="column-table-wrap">
                  <table className="table column-table">
                    <thead>
                      <tr>
                        <th>Column Name</th>
                        <th>Data Type</th>
                        <th>Key</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredColumns.map((c) => (
                        <tr key={c.name}>
                          <td>{c.name}</td>
                          <td>{c.dataType}</td>
                          <td>{c.key ? "PK" : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
