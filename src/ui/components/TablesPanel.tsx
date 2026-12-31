import { formatCount } from "../logic/format";
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { moveInList } from "../listFocus";
import { ContextMenu } from "./ContextMenu";
import { APPLICATION_NAMES, hasPrefix, rankSuggestions } from "../../core/metadata/names";
import type { ApplicationId } from "../../core/metadata/names";
import type { MetadataApi } from "../useMetadata";
import { Chevron } from "./Icons";

interface Props {
  readonly metadata: MetadataApi;
  /** The name of the active tab's environment, or null when it has none. */
  readonly environmentName: string | null;
  /** Put text into the editor at the cursor. */
  readonly onInsert: (text: string) => void;
  /** Double-click: a query for the whole table or view. */
  readonly onSelectAll: (table: string) => void;
  /** Go to the Tables and Views page, to load names. */
  readonly onOpenTables: () => void;
}

const SHOWN = 200;

/** The Tables section of the Code panel: search, a module filter, and a list of names that open to their column names. Click a name to put it in the query. */
export function TablesPanel({ metadata, environmentName, onInsert, onSelectAll, onOpenTables }: Props) {
  const [text, setText] = useState("");
  const [only, setOnly] = useState<ApplicationId | "all">("all");
  const [open, setOpen] = useState<string | null>(null);
  // The table that has, or had, the focus: Tab comes back to it.
  const [current, setCurrent] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ readonly table: string; readonly x: number; readonly y: number } | null>(null);
  const [columns, setColumns] = useState<readonly string[] | null>(null);
  // A single click puts the name in the query; it waits a moment so a double-click can take over instead.
  const clickTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (clickTimer.current !== null) window.clearTimeout(clickTimer.current);
    },
    [],
  );
  const cancelPendingClick = (): void => {
    if (clickTimer.current !== null) window.clearTimeout(clickTimer.current);
    clickTimer.current = null;
  };

  const { tables, settings } = metadata;
  const prefixGroups = useMemo(() => settings.applications.map((a) => a.prefixes), [settings]);
  const pool = useMemo(() => {
    if (only === "all") return tables;
    const prefixes = settings.applications.find((a) => a.id === only)?.prefixes ?? [];
    return tables.filter((t) => hasPrefix(t, prefixes));
  }, [tables, only, settings]);
  const shown = useMemo(() => {
    const typed = text.trim();
    return typed === "" ? pool.slice(0, SHOWN) : rankSuggestions(typed, pool, prefixGroups, SHOWN);
  }, [pool, text, prefixGroups]);

  const toggle = (table: string): void => {
    if (open === table) {
      setOpen(null);
      return;
    }
    setOpen(table);
    setColumns(null);
    void metadata.columnsOf(table).then((names) => {
      setColumns(names);
    });
  };

  const tabStop = current !== null && shown.includes(current) ? current : shown[0];
  const onKeys = (event: KeyboardEvent<HTMLUListElement>): void => {
    const table = event.target instanceof HTMLElement ? event.target.dataset["table"] : undefined;
    if (table !== undefined && ((event.key === "ArrowRight" && open !== table) || (event.key === "ArrowLeft" && open === table))) {
      event.preventDefault();
      toggle(table);
    } else moveInList(event);
  };

  if (environmentName === null) return <p className="muted section-body">Choose an environment for this tab to see its tables.</p>;

  return (
    <div className="section-body">
      {metadata.problem !== null ? <p className="notice notice-error" role="alert">{metadata.problem}</p> : null}
      {metadata.loading !== null ? <p className="muted">Loading {APPLICATION_NAMES[metadata.loading]} names…</p> : null}
      {tables.length === 0 && metadata.loading === null ? (
        <button type="button" className="notice-link" onClick={onOpenTables}>
          There are no table names for this environment yet. Get them in Tables and Views.
        </button>
      ) : null}
      {tables.length > 0 ? (
        <>
          <input type="search" className="input" placeholder="Search tables and views" aria-label="Search tables and views" value={text} onChange={(e) => { setText(e.target.value); }} />
          <select className="input" aria-label="Application" value={only} onChange={(e) => { setOnly(e.target.value as ApplicationId | "all"); }}>
            <option value="all">All applications</option>
            {metadata.applications
              .filter((a) => a.loadedAt !== null)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {APPLICATION_NAMES[a.id]}
                </option>
              ))}
          </select>
          <p className="muted small">
            {shown.length >= SHOWN ? `First ${String(SHOWN)} shown. Type to narrow.` : `${String(shown.length)} shown.`} {formatCount(pool.length)} names.
          </p>
          <ul className="file-list table-names" aria-label="Tables and Views" onKeyDown={onKeys} onFocus={(e) => { if (e.target instanceof HTMLElement && e.target.dataset["table"] !== undefined) setCurrent(e.target.dataset["table"]); }}>
            {shown.map((table) => (
              <li key={table}>
                <div className="table-row">
                  <button type="button" className="icon-button" tabIndex={-1} aria-expanded={open === table} aria-label={`Columns of ${table}`} onClick={() => { toggle(table); }}>
                    <Chevron open={open === table} />
                  </button>
                  <button
                    type="button"
                    className="file-link"
                    data-item
                    data-table={table}
                    // One Tab stop for the list. Up and Down go to the others, and Right shows the columns.
                    tabIndex={table === tabStop ? 0 : -1}
                    aria-expanded={open === table}
                    title="Click to put the name in the query. Double-click for SELECT * FROM this table. Right-click for more."
                    onContextMenu={(event) => {
                      event.preventDefault();
                      const box = event.currentTarget.getBoundingClientRect();
                      setMenu({ table, x: event.clientX > 0 ? event.clientX : box.left + 16, y: event.clientY > 0 ? event.clientY : box.bottom });
                    }}
                    onClick={() => {
                      cancelPendingClick();
                      clickTimer.current = window.setTimeout(() => {
                        clickTimer.current = null;
                        onInsert(table);
                      }, 260);
                    }}
                    onDoubleClick={() => {
                      cancelPendingClick();
                      onSelectAll(table);
                    }}
                  >
                    {table}
                  </button>
                </div>
                {open === table ? (
                  <ul className="column-list">
                    {columns === null ? <li className="muted">Loading columns…</li> : null}
                    {columns?.length === 0 ? <li className="muted">No columns found.</li> : null}
                    {columns?.map((c) => (
                      <li key={c}>
                        <button type="button" className="file-link" data-item tabIndex={-1} onClick={() => { onInsert(c); }}>
                          {c}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
          {menu !== null ? (
            <ContextMenu
              x={menu.x}
              y={menu.y}
              items={[
                { label: "Put the name in the query", onSelect: () => { onInsert(menu.table); } },
                { label: "SELECT * from this table", onSelect: () => { onSelectAll(menu.table); } },
                { label: open === menu.table ? "Hide the columns" : "Show the columns", onSelect: () => { toggle(menu.table); } },
              ]}
              onClose={() => { setMenu(null); }}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
