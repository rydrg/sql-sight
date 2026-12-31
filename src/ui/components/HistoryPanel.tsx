import { useCallback, useEffect, useState } from "react";
import type { HistoryEntry } from "../../core/history/history";
import type { EnvironmentSummary } from "../../core/ipc/contracts";
import { useClient } from "../clientContext";
import { durationText, queryPreview, rowsText, timeAgo } from "../logic/history";
import { EnvironmentBadge } from "./Badge";
import { ConfirmDialog } from "./ConfirmDialog";

interface Props {
  readonly environments: readonly EnvironmentSummary[];
  /** The tab whose queries are listed. Closing the tab removes them. */
  readonly tabId: string;
  /** Changes whenever a run finishes, so the list shows it. */
  readonly refreshToken: string;
  /** Put a past query into a new tab. */
  readonly onUse: (sql: string, environmentId: string) => void;
}

const PAGE = 100;

/** Past queries, newest first. Only the query text, time, environment, row count and duration are kept; never results. */
export function HistoryPanel({ environments, tabId, refreshToken, onUse }: Props) {
  const client = useClient();
  const [entries, setEntries] = useState<readonly HistoryEntry[]>([]);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [confirmClear, setConfirmClear] = useState(false);

  const load = useCallback(async () => {
    const answer = await client.getHistory({ limit, offset: 0, tabId, ...(text.trim() === "" ? {} : { text: text.trim() }) });
    if (answer.ok) {
      setEntries(answer.value.entries);
      setProblem(null);
    } else setProblem(answer.error.message);
  }, [client, limit, text, tabId]);

  useEffect(() => {
    // Wait a moment while typing in the search box.
    const timer = window.setTimeout(() => void load(), text === "" ? 0 : 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [load, refreshToken, text]);

  const nameOf = (id: string): EnvironmentSummary | undefined => environments.find((e) => e.id === id);
  const now = new Date();

  return (
    <div className="history-panel">
      <div className="results-head">
        <h2 className="results-title">History of This Tab</h2>
        <input type="search" className="input" placeholder="Search past queries" aria-label="Search past queries" value={text} onChange={(e) => { setText(e.target.value); setLimit(PAGE); }} />
        <span className="dialog-spacer" />
        <button type="button" className="btn" disabled={entries.length === 0 && text === ""} onClick={() => { setConfirmClear(true); }}>
          Delete history
        </button>
      </div>
      {problem !== null ? <p className="results-message notice-error" role="alert">{problem}</p> : null}
      {problem === null && entries.length === 0 ? <p className="results-message muted">{text === "" ? "Queries you run in this tab appear here. SQL Sight deletes them when the tab closes. It does not keep the results." : "No past query matches."}</p> : null}
      <ul className="history-list">
        {entries.map((entry) => {
          const env = nameOf(entry.environmentId);
          return (
            <li key={entry.id} className="history-item">
              <button type="button" className="history-main" title={entry.sql} onClick={() => { onUse(entry.sql, entry.environmentId); }}>
                <span className="history-sql">{queryPreview(entry.sql)}</span>
                <span className="history-meta">
                  {env !== undefined ? (<><EnvironmentBadge type={env.type} /> {env.name}</>) : "Deleted environment"} · {timeAgo(entry.executedAt, now)} · {rowsText(entry.rowCount)} · {durationText(entry.durationMs)}
                </span>
              </button>
              <button type="button" className="tab-close always" aria-label="Delete this entry" onClick={() => { void client.deleteHistoryEntry({ id: entry.id }).then(load); }}>
                ×
              </button>
            </li>
          );
        })}
      </ul>
      {entries.length >= limit ? (
        <p className="results-message">
          <button type="button" className="btn" onClick={() => { setLimit(limit + PAGE); }}>Show more</button>
        </p>
      ) : null}
      {confirmClear ? (
        <ConfirmDialog
          title="Delete the history of this tab?"
          message="This deletes the saved queries of this tab only. You cannot undo this."
          confirmLabel="Delete"
          cancelLabel="Cancel"
          onCancel={() => { setConfirmClear(false); }}
          onConfirm={() => { setConfirmClear(false); void client.deleteTabHistory({ tabId }).then(load); }}
        />
      ) : null}
    </div>
  );
}
